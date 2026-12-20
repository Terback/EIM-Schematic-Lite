// EIM Schematic Lite V2 Milestone 5: Virtual Lab instruments in the browser (Microsoft Edge via
// playwright-core). Optional and self-contained, like sim.mjs: install with `npm install` in e2e/.
//   1. start the app:  npm run dev -- --port 4317
//   2. run:            cd e2e && npm run instruments-sim
// usage: node instruments-sim.mjs <baseUrl> <outputDir>
// MEGO power (runtime) and voltage (undoable), VEGO readings, modes, OL and warnings, Zoolark's
// generator and oscilloscope screen, the expanded viewer with CH1 / CH2, save / reopen, exports
// unchanged while simulating, and the M5 fixes (switch artwork, transient settings before a run).
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output/instruments-sim';
const EXAMPLES = new URL('../examples/v2/', import.meta.url);
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
// Use the download / file-input fallbacks (no native file pickers in a headless browser).
await ctx.addInitScript(() => {
  delete window.showOpenFilePicker;
  delete window.showSaveFilePicker;
});
const page = await ctx.newPage();
const errors = [];
page.on('dialog', (d) => d.accept());
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};

await page.goto(BASE);
await page.waitForFunction(() => Object.keys(window.__schematic.getState().officialLibrary).length > 0);
await page.waitForTimeout(500);
const box = await page.locator('[data-testid=canvas]').boundingBox();

async function load(name) {
  const file = JSON.parse(fs.readFileSync(new URL(`${name}.schematic.json`, EXAMPLES), 'utf8'));
  await page.evaluate((f) => {
    const { components, wires, junctions, texts, shapes, symbols, probes, simSetup } = f;
    const s = window.__schematic.getState();
    s.loadDocument({ components, wires, junctions, texts, shapes: shapes ?? [], symbols: symbols ?? {}, ...(probes ? { probes } : {}), ...(simSetup ? { simSetup } : {}) });
  }, file);
  await page.waitForTimeout(150);
  await page.keyboard.press('Home');
  await page.waitForTimeout(300);
}
const scr = async (x, y) => {
  const v = await page.evaluate(() => window.__schematic.getState().view);
  return { x: box.x + x * v.zoom + v.offsetX, y: box.y + y * v.zoom + v.offsetY };
};
const comp = (ref) => page.evaluate((r) => window.__schematic.getState().doc.components.find((x) => x.ref === r), ref);
const state = () =>
  page.evaluate(() => {
    const s = window.__schematic.getState();
    return { doc: JSON.stringify(s.doc), past: s.past.length };
  });
const sceneHtml = () => page.evaluate(() => document.querySelector('[data-testid=canvas] > g > g:nth-of-type(1)')?.innerHTML ?? '');
const instValue = (ref) => page.locator(`[data-testid=inst-control][data-part="${ref}"] [data-testid=inst-value]`).textContent().catch(() => null);
const waitInst = async (ref, re, ms = 4000) => {
  const t0 = Date.now();
  let v = null;
  while (Date.now() - t0 < ms) {
    v = await instValue(ref);
    if (v !== null && re.test(v)) return { ok: true, v };
    await page.waitForTimeout(100);
  }
  return { ok: false, v };
};
const diagCodes = () => page.evaluate(() => [...document.querySelectorAll('[data-testid=sim-diagnostic]')].map((d) => d.getAttribute('data-code')));
const waitDone = async (ms = 15000) => {
  try {
    await page.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: ms });
    return true;
  } catch {
    return false;
  }
};
/** Shortcuts are ignored while a field has focus (like a user clicking the canvas first). */
const key = async (k) => {
  if (!/^Escape$/.test(k)) await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.keyboard.press(k);
};
const diffAt = (a, b) => {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return i >= a.length && a.length === b.length ? '' : `${a.slice(Math.max(0, i - 60), i + 60)} ≠ ${b.slice(Math.max(0, i - 60), i + 60)}`;
};
const exportSvg = async (name) => {
  await key('Control+e');
  await page.waitForSelector('[data-testid=export-go]');
  await page.click('button:text-is("SVG")');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
  const file = path.join(OUT, name);
  await dl.saveAs(file);
  return fs.readFileSync(file, 'utf8');
};
const run = () => page.click('[data-testid=sim-run]');

// ── 1. MEGO + VEGO: Ohm's law ──
await load('25-mego-vego-ohms-law');
const scene0 = await sceneHtml();
const svg0 = await exportSvg('25-design.svg');
const before = await state();
await run();
check('three instruments in the panel', (await page.locator('[data-testid=inst-control]').count()) === 3);
let r = await waitInst('M1', /^6\.000 V$/);
check('VEGO M1 (V, across R2) reads 6.000 V', r.ok, r.v);
r = await waitInst('M2', /^3\.000 mA$/);
check('VEGO M2 (mA, in series) reads 3.000 mA', r.ok, r.v);
r = await waitInst('U1', /9\.00 V/);
check('MEGO shows 9 V and its current', r.ok && /3\.00 mA/.test(r.v), r.v);
check('Run changes neither the document nor history', JSON.stringify(await state()) === JSON.stringify(before));
check('live displays are drawn on the canvas (editor only)', (await sceneHtml()) !== scene0);
await page.screenshot({ path: `${OUT}/1-mego-vego.png` });
check('export while simulating = export in Design Mode (byte for byte)', (await exportSvg('25-running.svg')) === svg0);

{
  const past0 = (await state()).past;
  await page.click('[data-testid=mego-up]');
  r = await waitInst('M1', /^6\.067 V$/);
  check('MEGO + 0.1 V → 9.1 V: M1 reads 6.067 V (live)', r.ok, r.v);
  const cfg = (await comp('U1')).config;
  check('the voltage is document data (one undo step)', cfg?.outputVoltage === 9.1 && (await state()).past === past0 + 1, JSON.stringify(cfg));
  await key('Control+z');
  r = await waitInst('M1', /^6\.000 V$/);
  check('undo → 9 V, 6.000 V', r.ok, r.v);
  await page.fill('[data-testid=mego-voltage]', '30');
  await key('Enter');
  await page.waitForTimeout(150);
  check('30 V is refused (3–24 V), never clamped', (await page.locator('[data-testid=inst-error]').count()) === 1 && (await comp('U1')).config.outputVoltage === 9, await page.locator('[data-testid=inst-error]').textContent().catch(() => ''));
  await key('Escape');
  await page.fill('[data-testid=mego-voltage]', '12');
  await key('Enter');
  r = await waitInst('M1', /^8\.000 V$/);
  check('typing 12 V → M1 reads 8.000 V', r.ok, r.v);
  await key('Control+z');
  await waitInst('M1', /^6\.000 V$/);
}
{
  // MEGO's ON/OFF button on the canvas: runtime only.
  const u1 = await comp('U1');
  const docBefore = await state();
  const p = await scr(u1.x - 99.6, u1.y + 41.4);
  await page.mouse.click(p.x, p.y);
  r = await waitInst('U1', /^Off$/);
  check('clicking ON/OFF switches MEGO off', r.ok, r.v);
  r = await waitInst('M1', /^0\.000 V$/);
  check('the circuit goes dead: M1 reads 0.000 V', r.ok, r.v);
  const after = await state();
  check('power is not document data (no edit, no history step)', after.doc === docBefore.doc && after.past === docBefore.past, diffAt(docBefore.doc, after.doc) || `past ${docBefore.past} → ${after.past}`);
  await page.screenshot({ path: `${OUT}/2-mego-off.png` });
  await page.mouse.click(p.x, p.y);
  r = await waitInst('M1', /^6\.000 V$/);
  check('on again: 6.000 V', r.ok, r.v);
}
{
  // VEGO dial on the canvas: next measurement (V → Ω), undoable; Ω on a live circuit warns.
  const m1 = await comp('M1');
  const p = await scr(m1.x - 0.7, m1.y + 4);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(250);
  check('clicking the dial selects Ω (document data)', (await comp('M1')).config.measurementMode === 'Ω');
  r = await waitInst('M1', /^----$/);
  check('Ω on a powered circuit: no reading (dashes)', r.ok, r.v);
  check('… and an educational warning', (await diagCodes()).includes('sim-instrument'), JSON.stringify(await diagCodes()));
  await page.screenshot({ path: `${OUT}/3-vego-ohm-live.png` });
  await key('Control+z');
  r = await waitInst('M1', /^6\.000 V$/);
  check('undo → V, 6.000 V', r.ok, r.v);
  await page.selectOption('[data-testid=inst-control][data-part="M2"] [data-testid=vego-mode]', 'V');
  r = await waitInst('M2', /^9\.000 V$/);
  check('M2 switched to V while in series: reads ~ the whole 9 V (a voltmeter in series)', r.ok, r.v);
  r = await waitInst('M1', /^0\.000 V$/);
  check('… and the circuit current stops (M1 ≈ 0 V)', r.ok, r.v);
  await key('Control+z');
}
await run();
await page.evaluate(() => window.__schematic.getState().setSelection([]));
await page.waitForTimeout(150);
check('Stop: the scene is Design Mode again', (await sceneHtml()) === scene0, diffAt(scene0, await sceneHtml()).slice(0, 200));

// ── 2. Ohmmeter ──
await load('26-vego-ohmmeter');
await run();
r = await waitInst('M1', /^6\.9 kΩ$/);
check('ohmmeter: 4.7k + 2.2k = 6.9 kΩ (auto-ranged)', r.ok, r.v);
r = await waitInst('M2', /^1 MΩ$/);
check('ohmmeter: 1 MΩ', r.ok, r.v);
{
  // Open circuit: delete the wire at R3's top → OL.
  await page.evaluate(() => {
    const s = window.__schematic.getState();
    const r3 = s.doc.components.find((c) => c.ref === 'R3');
    const w = s.doc.wires.find((x) => (x.a.x === r3.x && x.a.y === r3.y - 30) || (x.b.x === r3.x && x.b.y === r3.y - 30));
    s.commit({ ...s.doc, wires: s.doc.wires.filter((x) => x !== w) });
  });
  r = await waitInst('M2', /^OL$/);
  check('a lead disconnected: OL', r.ok, r.v);
  await page.screenshot({ path: `${OUT}/4-ohmmeter-ol.png` });
  await key('Control+z');
  r = await waitInst('M2', /^1 MΩ$/);
  check('undo: 1 MΩ again', r.ok, r.v);
}
await run();

// ── 3. Mistakes ──
await load('28-meter-mistakes');
await run();
r = await waitInst('M1', /^OL$/);
check('mA across the supply: OL', r.ok, r.v);
await page.waitForTimeout(300);
const codes = await diagCodes();
check('warnings: fuse / short circuit / wrong jack', ['sim-instrument', 'sim-rating', 'sim-short-circuit'].every((c) => codes.includes(c)), JSON.stringify(codes));
await page.screenshot({ path: `${OUT}/5-mistakes.png` });
await run();

// ── 4. Zoolark: generator + oscilloscope ──
await load('27-zoolark-rc-low-pass');
const zScene0 = await sceneHtml();
const zSvg0 = await exportSvg('27-design.svg');
await run();
check('transient run finishes', await waitDone(), await page.locator('[data-testid=wave-status]').textContent());
await page.waitForTimeout(200);
let sc = await sceneHtml();
check("Zoolark's screen shows the simulated CH1 and CH2", sc.includes('data-zoolark-scope="tran"') && sc.includes('data-scope-trace="ch1"') && sc.includes('data-scope-trace="ch2"'));
check('the time base is 500 µs/div (≈ 3 periods of 1 kHz)', sc.includes('>500us<'));
await page.screenshot({ path: `${OUT}/6-zoolark-scope.png` });
await page.click('[data-testid=zoolark-expand]');
await page.waitForTimeout(250);
check('Expand maximizes the waveform viewer', (await page.locator('[data-testid=wave-viewer]').getAttribute('data-maximized')) === 'true');
const rowNames = await page.evaluate(() => [...document.querySelectorAll('[data-testid=wave-row]')].map((x) => x.textContent));
check('the viewer lists Z1 CH1 and Z1 CH2 next to the probes', rowNames.some((t) => /Z1 CH1/.test(t)) && rowNames.some((t) => /Z1 CH2/.test(t)), String(rowNames.length));
check('four traces (2 probes + 2 channels)', (await page.locator('[data-testid=wave-trace]').count()) === 4);
const ppOf = (name) => page.evaluate((n) => [...document.querySelectorAll('[data-testid=wave-row]')].find((x) => x.textContent.includes(n))?.querySelector('[data-testid=wave-pp]')?.textContent ?? '', name);
check('CH1 pp = 4.000 V (amplitude 2 V)', /^4\.000 V$/.test(await ppOf('Z1 CH1')), await ppOf('Z1 CH1'));
await page.screenshot({ path: `${OUT}/7-viewer-expanded.png` });
check('scope channels are not document probes', (await page.evaluate(() => window.__schematic.getState().doc.probes.length)) === 2);
await page.click('[data-testid=wave-maximize]');
await page.waitForTimeout(150);

{
  const past0 = (await state()).past;
  await page.selectOption('[data-testid=zoolark-wave]', 'square');
  check('waveform → square (document data, one undo step)', (await comp('Z1')).config.waveform === 'square' && (await state()).past === past0 + 1);
  check('rerun finishes', await waitDone());
  await page.waitForTimeout(200);
  sc = await sceneHtml();
  check('the generator keeps running in Oscilloscope mode: traces still drawn', sc.includes('data-scope-trace="ch2"'));
  await page.fill('[data-testid=zoolark-frequency]', '5');
  await key('Enter');
  check('frequency → 5 kHz reruns', await waitDone());
  await page.waitForTimeout(200);
  sc = await sceneHtml();
  check('time base follows: 100 µs/div', sc.includes('>100us<'), (sc.match(/>(\d+)(us|ms)</) ?? [])[0]);
  await page.fill('[data-testid=zoolark-amplitude]', '5');
  await key('Enter');
  await page.waitForTimeout(150);
  check('amplitude 5 V is refused (official range ±4 V)', (await comp('Z1')).config.amplitude === '2' && (await page.locator('[data-testid=inst-error]').count()) === 1);
  await key('Escape');
}
{
  // Click the Zoolark screen: Function Generator page (undoable).
  const z1 = await comp('Z1');
  const p = await scr(z1.x - 20, z1.y - 5);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(300);
  check('clicking the screen shows the Function Generator page', (await comp('Z1')).config.instrumentMode === 'function-generator' && !(await sceneHtml()).includes('data-zoolark-scope'));
  await page.screenshot({ path: `${OUT}/8-zoolark-fg.png` });
  await key('Control+z');
  await page.waitForTimeout(300);
  check('undo: Oscilloscope again', (await comp('Z1')).config.instrumentMode === 'oscilloscope');
}
await page.waitForTimeout(300);
await waitDone();
check('export while simulating (Oscilloscope with traces) = Design Mode export', (await exportSvg('27-running.svg')) === zSvg0);
await run();
await page.waitForTimeout(150);

// Save / reopen keeps the instrument settings.
{
  const saved = JSON.parse((await state()).doc);
  const [dl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
  const file = path.join(OUT, 'instruments.schematic.json');
  await dl.saveAs(file);
  await page.evaluate(() => window.__schematic.getState().commit({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }));
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
  await fc.setFiles(file);
  await page.waitForTimeout(500);
  const reopened = JSON.parse((await state()).doc);
  const sorted = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
  const cfgs = (d) => JSON.stringify(d.components.map((c) => [c.ref, sorted(c.config ?? null)]));
  check('save / reopen keeps the instrument settings', cfgs(reopened) === cfgs(saved), cfgs(reopened).slice(0, 120));
  check('… and the probes and analysis', JSON.stringify(reopened.probes) === JSON.stringify(saved.probes) && JSON.stringify(reopened.simSetup) === JSON.stringify(saved.simSetup));
  await page.keyboard.press('Home');
  await page.waitForTimeout(200);
  check('reopened scene = the original Design Mode scene', (await sceneHtml()) === zScene0);
  check('export after reopening = the first export', (await exportSvg('27-reopened.svg')) === zSvg0);
}

// ── 5. Fixes: switch artwork, transient settings before a run ──
await load('07-switches');
const swScene = await sceneHtml();
await run();
await page.waitForTimeout(300);
check('running with all switches in their default state draws the definitions', (await sceneHtml()) === swScene);
{
  const sw1 = await comp('SW1');
  const p = await scr(sw1.x, sw1.y - 3);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(300);
  const sc1 = await sceneHtml();
  check('a closed SPST is drawn closed while simulating', sc1 !== swScene);
  await page.screenshot({ path: `${OUT}/9-switch-closed.png` });
  const sw3 = await comp('SW3');
  const q = await scr(sw3.x, sw3.y);
  await page.mouse.click(q.x, q.y);
  await page.waitForTimeout(300);
  check('the SPDT is drawn on contact 3', (await sceneHtml()) !== sc1);
  await page.screenshot({ path: `${OUT}/10-spdt-3.png` });
  const sw2 = await comp('SW2');
  const b2 = await scr(sw2.x, sw2.y - 3);
  const unselect = () => page.evaluate(() => window.__schematic.getState().setSelection([]));
  await unselect();
  const beforePress = await sceneHtml();
  await page.mouse.move(b2.x, b2.y);
  await page.mouse.down();
  await page.waitForTimeout(250);
  check('a held push button is drawn pressed', (await sceneHtml()) !== beforePress);
  await page.screenshot({ path: `${OUT}/11-button-pressed.png` });
  await page.mouse.up();
  await page.waitForTimeout(250);
  await unselect();
  check('released: drawn up again', (await sceneHtml()) === beforePress);
  const svgRun = await exportSvg('07-running.svg');
  await run();
  await page.waitForTimeout(200);
  const svgDesign = await exportSvg('07-design.svg');
  check('switch states: export while simulating = export in Design Mode', svgRun === svgDesign);
  check('Design Mode draws the symbol definitions (open switch artwork)', (await sceneHtml()) !== sc1);
  await key('Control+z');
  await key('Control+z');
}
await load('09-rc-charging');
check('transient settings button is in the toolbar before a run', await page.locator('[data-testid=sim-setup]').isVisible());
await page.click('[data-testid=sim-setup]');
check('… it opens the settings', await page.locator('[data-testid=sim-setup-popover]').isVisible());
await page.fill('[data-testid=setup-duration]', '5m');
await key('Enter');
await page.waitForTimeout(150);
check('Duration 5 ms is stored (document data)', (await page.evaluate(() => window.__schematic.getState().doc.simSetup?.stop)) === 0.005);
await page.selectOption('[data-testid=setup-start]', 'zero');
check('Starting State: discharged', (await page.evaluate(() => window.__schematic.getState().doc.simSetup?.start)) === 'zero');
await page.screenshot({ path: `${OUT}/12-setup-popover.png` });
await key('Escape');
await page.waitForTimeout(100);
check('Esc closes it', (await page.locator('[data-testid=sim-setup-popover]').count()) === 0);
await run();
check('the run uses the settings (5 ms)', await waitDone());
const stop = await page.evaluate(() => {
  const ds = document.querySelector('[data-testid=wave-plot]')?.dataset;
  return ds ? +ds.t1 : NaN;
});
check('the viewer shows 0 … 5 ms', Math.abs(stop - 0.005) < 1e-9, String(stop));
await run();

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
const failed = results.filter((x) => !x.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
await browser.close();
process.exit(failed.length ? 1 : 0);
