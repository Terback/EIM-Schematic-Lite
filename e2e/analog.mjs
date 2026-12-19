// EIM Schematic Lite V2 Milestone 4: analog devices (BJT, MOSFET, op-amp, NE555) in the browser
// (Microsoft Edge via playwright-core). Optional and self-contained, like transient.mjs.
//   1. start the app:  npm run dev -- --port 4317
//   2. run:            cd e2e && npm run analog
// usage: node analog.mjs <baseUrl> <outputDir>
// Loads the M4 examples, runs DC and transient, checks readings, device states, ratings warnings,
// unknown part numbers, the movable probe tags and the waveform viewer's maximize button, and that
// none of it reaches the scene (= exports). Screenshots for review.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output/analog';
const EXAMPLES = new URL('../examples/v2/', import.meta.url);
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
const page = await ctx.newPage();
const errors = [];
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

async function load(prefix) {
  const name = fs.readdirSync(EXAMPLES).find((f) => f.startsWith(prefix));
  const file = JSON.parse(fs.readFileSync(new URL(name, EXAMPLES), 'utf8'));
  await page.evaluate((f) => {
    const { components, wires, junctions, texts, shapes, symbols, probes, simSetup } = f;
    const s = window.__schematic.getState();
    s.loadDocument({ components, wires, junctions, texts, shapes: shapes ?? [], symbols: symbols ?? {}, ...(probes ? { probes } : {}), ...(simSetup ? { simSetup } : {}) });
  }, file);
  await page.waitForTimeout(150);
  await page.keyboard.press('Home');
  await page.waitForTimeout(250);
}
const docJson = () => page.evaluate(() => JSON.stringify(window.__schematic.getState().doc));
const past = () => page.evaluate(() => window.__schematic.getState().past.length);
const sceneHtml = () => page.evaluate(() => document.querySelector('[data-testid=canvas] > g > g:nth-of-type(1)')?.innerHTML ?? '');
const codes = () => page.evaluate(() => [...document.querySelectorAll('[data-testid=sim-diagnostic]')].map((e) => `${e.getAttribute('data-severity')}:${e.getAttribute('data-code')}`));
const states = () => page.evaluate(() => [...document.querySelectorAll('[data-testid=sim-state]')].map((e) => e.getAttribute('data-state')));
const tag = (label) =>
  page.evaluate((l) => {
    const p = (window.__schematic.getState().doc.probes ?? []).find((x) => x.label === l);
    return document.querySelector(`[data-testid=probe-tag][data-probe="${p?.id}"]`)?.getAttribute('data-value') ?? null;
  }, label);
const row = (label) =>
  page.evaluate((l) => {
    const p = (window.__schematic.getState().doc.probes ?? []).find((x) => x.label === l);
    const r = document.querySelector(`[data-testid=wave-row][data-probe="${p?.id}"]`);
    if (!r) return null;
    const cell = (k) => r.querySelector(`[data-testid=${k}]`)?.textContent ?? '';
    return { pp: cell('wave-pp'), freq: cell('wave-freq') };
  }, label);
const waitDone = async (ms = 20000) => {
  try {
    await page.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: ms });
    return true;
  } catch {
    return false;
  }
};
const setValue = (ref, value) =>
  page.evaluate(
    ([r, v]) => {
      const s = window.__schematic.getState();
      s.commit({ ...s.doc, components: s.doc.components.map((c) => (c.ref === r ? { ...c, value: v } : c)) });
    },
    [ref, value],
  );
const num = (s) => parseFloat(String(s).replace('−', '-'));
const near = (s, v, rel) => Math.abs(num(s) - v) <= Math.abs(v) * rel;
const run = () => page.click('[data-testid=sim-run]');

// ── 1. BJT switch (DC): readings, states, LED, value edits ──
await load('16-');
{
  const before = await docJson();
  const scene = await sceneHtml();
  await run();
  await page.waitForTimeout(600);
  check('BJT switch: I(D1) ≈ 19.65 mA', /mA$/.test(await tag('I(D1)')) && near(await tag('I(D1)'), 19.65, 0.002), await tag('I(D1)'));
  check('BJT switch: Vce(sat) ≈ 56.7 mV', /mV$/.test(await tag('Vce')) && near(await tag('Vce'), 56.7, 0.005), await tag('Vce'));
  check('Q1 is shown saturated', (await states()).includes('saturated'), (await states()).join(', '));
  check('the LED glows', (await page.locator('[data-testid=led-glow]').count()) === 1);
  check('no error or warning diagnostics', !(await codes()).some((c) => /^(error|warning)/.test(c)), (await codes()).join(' '));
  // V2 M5: interactive parts show their state while running (the saved-closed switch is drawn
  // closed); stopping returns to the Design Mode scene (exports: instruments-sim.mjs).
  check('running does not change the document; the closed switch is drawn closed', (await docJson()) === before && (await sceneHtml()) !== scene);
  await run();
  await page.waitForTimeout(200);
  check('Stop: the scene is the Design Mode scene again', (await sceneHtml()) === scene);
  await run();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/1-bjt-switch.png` });
  await setValue('RB', '1Meg');
  await page.waitForTimeout(600);
  check('RB = 1 MΩ: Q1 becomes active (live rerun)', (await states()).includes('active'), (await states()).join(', '));
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(600);
  check('undo: saturated again', (await states()).includes('saturated'));

  // Movable probe tags: drag = one undo step, double-click resets.
  const box = page.locator('[data-testid=probe-tag]').first().locator('[data-testid=probe-tag-box]');
  const b = await box.boundingBox();
  const p0 = await past();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 60, b.y + b.height / 2 + 40, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(150);
  const off = await page.evaluate(() => window.__schematic.getState().doc.probes[0].tagOffset);
  check('dragging a probe tag saves tagOffset', off && off.x > 20 && off.y > 10, JSON.stringify(off));
  check('the drag is one undo step', (await past()) === p0 + 1);
  await page.screenshot({ path: `${OUT}/2-tag-moved.png` });
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(150);
  check('undo puts the tag back', !(await page.evaluate(() => window.__schematic.getState().doc.probes[0].tagOffset)));
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(150);
  const b2 = await box.boundingBox();
  await page.mouse.dblclick(b2.x + b2.width / 2, b2.y + b2.height / 2);
  await page.waitForTimeout(150);
  check('double-click resets the tag position', !(await page.evaluate(() => window.__schematic.getState().doc.probes[0].tagOffset)));
  await run();
}

// ── 2. Inverting amplifier (transient): gain −4.7, maximize ──
await load('19-');
{
  await run();
  check('inverting amplifier: run finishes', await waitDone());
  const r = await row('Vout');
  check('Vout peak-to-peak ≈ 4.70 V (gain −4.7)', near(r.pp, 4.7, 0.005), r.pp);
  check('Vout frequency 1 kHz', /1\.000 kHz/.test(r.freq), r.freq);
  const viewer = page.locator('[data-testid=wave-viewer]');
  const h0 = (await viewer.boundingBox()).height;
  await page.click('[data-testid=wave-maximize]');
  await page.waitForTimeout(200);
  check('maximize enlarges the viewer', (await viewer.getAttribute('data-maximized')) === 'true' && (await viewer.boundingBox()).height > h0 + 100);
  await page.screenshot({ path: `${OUT}/3-inverting-maximized.png` });
  await page.click('[data-testid=wave-maximize]');
  await page.waitForTimeout(200);
  check('restore returns it to its size', (await viewer.getAttribute('data-maximized')) === 'false' && Math.abs((await viewer.boundingBox()).height - h0) < 2);
  await setValue('U1', 'XYZ123');
  await page.waitForTimeout(800);
  check('an unknown op-amp part number is an error, never substituted', (await codes()).some((c) => c.startsWith('error:')), (await codes()).join(' '));
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  await run();
}

// ── 3. Voltage follower (DC): output current limit → rating warning ──
await load('21-');
{
  await run();
  await page.waitForTimeout(600);
  check('follower: no warnings with 1 kΩ loads', !(await codes()).some((c) => /^(error|warning)/.test(c)), (await codes()).join(' '));
  await setValue('RL2', '10');
  await page.waitForTimeout(800);
  check('a 10 Ω load hits the LM358 output current limit (sim-rating)', (await codes()).includes('warning:sim-rating'), (await codes()).join(' '));
  check('the op-amp state says current limit', (await states()).some((s) => /limit/.test(s)), (await states()).join(', '));
  await page.screenshot({ path: `${OUT}/4-follower-limit.png` });
  await page.keyboard.press('Control+z');
  await run();
}

// ── 4. 555 astable (transient, 3 s): frequency, responsiveness ──
await load('23-');
{
  await run();
  check('555 astable: 3 s run finishes', await waitDone(30000), await page.locator('[data-testid=wave-status]').textContent());
  check('over the whole run (first charge from 0 V) no misleading frequency', /—/.test((await row('Vout')).freq), (await row('Vout')).freq);
  // Cursors A = 1.5 s, B = 3 s: the measurements cover the steady oscillation.
  const plot = page.locator('[data-testid=wave-plot]');
  const at = async (t) => {
    const b = await plot.boundingBox();
    const d = await plot.evaluate((e) => ({ t0: +e.dataset.t0, t1: +e.dataset.t1, l: +e.dataset.plotLeft, w: +e.dataset.plotWidth }));
    return { x: b.x + d.l + ((t - d.t0) / (d.t1 - d.t0)) * d.w, y: b.y + b.height * 0.5 };
  };
  const pa = await at(1.5);
  await page.mouse.click(pa.x, pa.y);
  const pb = await at(2.999);
  await page.keyboard.down('Shift');
  await page.mouse.click(pb.x, pb.y);
  await page.keyboard.up('Shift');
  await page.waitForTimeout(200);
  const r = await row('Vout');
  check('Vout ≈ 1.44 Hz between the cursors', /Hz/.test(r.freq) && near(r.freq, 1.438, 0.01), r.freq);
  check('Vc swings 3 V…6 V between the cursors (pp ≈ 3 V)', near((await row('Vc')).pp, 3, 0.01), (await row('Vc')).pp);
  await page.screenshot({ path: `${OUT}/5-555-astable.png` });
  await page.selectOption('[data-testid=sim-analysis]', 'dc');
  await page.waitForTimeout(800);
  check('DC analysis of the astable: oscillation info, not an error', (await codes()).includes('info:sim-timer-dc') && !(await codes()).some((c) => c.startsWith('error:')), (await codes()).join(' '));
  await page.keyboard.press('Control+z');
  await run();
}

// ── 5. 555 monostable and MOSFET switch run cleanly ──
for (const [prefix, name] of [['24-', 'monostable'], ['18-', 'MOSFET switch'], ['17-', 'CE amplifier'], ['22-', 'active filter'], ['20-', 'non-inverting']]) {
  await load(prefix);
  await run();
  const ok = await waitDone(30000);
  check(`${name}: transient run finishes without errors`, ok && !(await codes()).some((c) => c.startsWith('error:')), (await codes()).join(' '));
  await page.screenshot({ path: `${OUT}/6-${prefix}${name.replace(/\s+/g, '-')}.png` });
  await run();
}

check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
