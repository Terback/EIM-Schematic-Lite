// EIM Schematic Lite V2 Milestone 3: transient simulation and waveform viewer checks (Microsoft Edge
// via playwright-core). Optional and self-contained, like sim.mjs: install with `npm install` in e2e/.
//   1. start the app:  npm run dev -- --port 4317
//   2. run:            cd e2e && npm run transient
// usage: node transient.mjs <baseUrl> <outputDir>
// Analysis selector (document data, undoable), background runs with progress, traces per probe,
// cursors (schematic values follow cursor A), zoom / pan / fit, measurements, trace visibility,
// duration and initial-state settings, live reruns on edits, waveform source editing, DC mode with
// waveform sources, error reporting, responsiveness during a long run, and that none of it reaches
// the scene (= exports). Screenshots for review.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output/transient';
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

async function load(name) {
  const file = JSON.parse(fs.readFileSync(new URL(`${name}.schematic.json`, EXAMPLES), 'utf8'));
  await page.evaluate((f) => {
    const { components, wires, junctions, texts, shapes, symbols, probes, simSetup } = f;
    const s = window.__schematic.getState();
    s.loadDocument({ components, wires, junctions, texts, shapes: shapes ?? [], symbols: symbols ?? {}, ...(probes ? { probes } : {}), ...(simSetup ? { simSetup } : {}) });
  }, file);
  await page.waitForTimeout(150);
  await page.keyboard.press('Home');
  await page.waitForTimeout(250);
}
const state = () =>
  page.evaluate(() => {
    const s = window.__schematic.getState();
    return { doc: JSON.stringify(s.doc), past: s.past.length };
  });
const sceneHtml = () => page.evaluate(() => document.querySelector('[data-testid=canvas] > g > g:nth-of-type(1)')?.innerHTML ?? '');
const waitDone = async (ms = 10000) => {
  try {
    await page.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: ms });
    return true;
  } catch {
    return false;
  }
};
const statusText = () => page.locator('[data-testid=wave-status]').textContent();
const traceCount = () => page.locator('[data-testid=wave-trace]').count();
const row = (label) =>
  page.evaluate((l) => {
    const s = window.__schematic.getState();
    const p = (s.doc.probes ?? []).find((x) => x.label === l);
    const r = document.querySelector(`[data-testid=wave-row][data-probe="${p?.id}"]`);
    if (!r) return null;
    const cell = (k) => r.querySelector(`[data-testid=${k}]`)?.textContent ?? '';
    return { a: cell('wave-at-a'), pp: cell('wave-pp'), freq: cell('wave-freq') };
  }, label);
const tag = (label) =>
  page.evaluate((l) => {
    const s = window.__schematic.getState();
    const p = (s.doc.probes ?? []).find((x) => x.label === l);
    return document.querySelector(`[data-testid=probe-tag][data-probe="${p?.id}"]`)?.getAttribute('data-value') ?? null;
  }, label);
/** Screen point of time t (s) on the plot, `fy` = fraction of the plot height. */
const plotAt = async (t, fy = 0.5) => {
  const el = page.locator('[data-testid=wave-plot]');
  const b = await el.boundingBox();
  // Plot attributes are in plot units; since V2.0.1 the viewer may be drawn at an Interface
  // Scale, so convert them to screen px with the drawn width over the plot's own width.
  const a = await el.evaluate((e) => ({ t0: +e.dataset.t0, t1: +e.dataset.t1, l: +e.dataset.plotLeft, w: +e.dataset.plotWidth, u: e.width?.baseVal?.value || e.clientWidth }));
  const k = a.u > 0 ? b.width / a.u : 1;
  return { x: b.x + (a.l + ((t - a.t0) / (a.t1 - a.t0)) * a.w) * k, y: b.y + b.height * fy };
};
const num = (s) => parseFloat(String(s).replace('−', '-'));

// ── 1. RC charging: analysis from the file, Run, traces, cursors ──
await load('09-rc-charging');
check('the analysis selector shows Transient (saved in the file)', (await page.locator('[data-testid=sim-analysis]').inputValue()) === 'tran');
check('the Run button says Run Transient', /Run Transient/.test(await page.locator('[data-testid=sim-run]').textContent()));
const before = await state();
const sceneBefore = await sceneHtml();
await page.click('[data-testid=sim-run]');
check('the waveform viewer opens', await page.locator('[data-testid=wave-viewer]').isVisible());
check('the run finishes in the background', await waitDone(), await statusText());
check('one trace per probe (3)', (await traceCount()) === 3);
check('status shows the point count', /points/.test(await statusText()), await statusText());
check('Run changes neither the document nor history', JSON.stringify(await state()) === JSON.stringify(before));
check('the panel says Transient', /Transient/.test(await page.locator('[data-testid=sim-panel]').textContent()));
// 20 ms = two periods: the run ends discharged, 5 V × e^(−5) ≈ 33.5 mV.
check('probe tags show the values at the end of the run', /^33\.\d\d mV$/.test(await tag('Vc')), await tag('Vc'));
await page.screenshot({ path: `${OUT}/1-rc-running.png` });

{
  const p = await plotAt(1e-3);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(200);
  const tA = await page.locator('[data-testid=wave-cursor-a]').getAttribute('data-t');
  check('click places cursor A near 1 ms (snapped to a time point)', Math.abs(+tA - 1e-3) < 5e-5, tA);
  const r = await row('Vc');
  const expected = 5 * (1 - Math.exp(-+tA / 1e-3));
  check('readout: Vc at A = 5 (1 − e^(−t/RC))', Math.abs(num(r.a) - expected) < 0.01, `${r.a} vs ${expected.toFixed(3)}`);
  check('the schematic probe tag shows the same value as cursor A', (await tag('Vc')) === r.a, `${await tag('Vc')} / ${r.a}`);
  check('the panel says the values are at A', /values at A/.test(await page.locator('[data-testid=sim-status]').textContent()));
  const q = await plotAt(6e-3);
  await page.keyboard.down('Shift');
  await page.mouse.click(q.x, q.y);
  await page.keyboard.up('Shift');
  await page.waitForTimeout(200);
  const dt = await page.locator('[data-testid=wave-dt]').textContent();
  check('Shift+click places cursor B; Δt ≈ 5 ms', Math.abs(num(dt) - 5) < 0.1 && / ms/.test(dt), dt);
  check('Vin frequency measured over A–B is shown', /Hz|—/.test((await row('Vin')).freq), (await row('Vin')).freq);
  // Drag cursor A to 2 ms.
  const a = await plotAt(+tA);
  const a2 = await plotAt(2e-3);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a2.x, a2.y, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const tA2 = +(await page.locator('[data-testid=wave-cursor-a]').getAttribute('data-t'));
  check('dragging cursor A moves it to 2 ms', Math.abs(tA2 - 2e-3) < 1e-4, tA2);
  check('cursors are not document data', JSON.stringify(await state()) === JSON.stringify(before));
  await page.screenshot({ path: `${OUT}/2-rc-cursors.png` });
}

// Zoom, pan, fit.
{
  const plot = page.locator('[data-testid=wave-plot]');
  const t1 = +(await plot.getAttribute('data-t1'));
  const p = await plotAt(5e-3);
  await page.mouse.move(p.x, p.y);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -100);
  await page.waitForTimeout(200);
  const z0 = +(await plot.getAttribute('data-t0'));
  const z1 = +(await plot.getAttribute('data-t1'));
  check('wheel zooms the time axis about the pointer', z1 - z0 < (t1 * 0.5) && z0 < 5e-3 && z1 > 5e-3, `${z0}…${z1}`);
  const m = await plotAt((z0 + z1) / 2, 0.8);
  await page.mouse.move(m.x, m.y);
  await page.mouse.down();
  await page.mouse.move(m.x - 150, m.y, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(150);
  const p0 = +(await plot.getAttribute('data-t0'));
  check('dragging pans the zoomed view', p0 > z0, `${z0} → ${p0}`);
  await page.screenshot({ path: `${OUT}/3-rc-zoomed.png` });
  await page.click('[data-testid=wave-fit]');
  await page.waitForTimeout(100);
  check('Fit shows the whole run again', +(await plot.getAttribute('data-t0')) === 0 && Math.abs(+(await plot.getAttribute('data-t1')) - 0.02) < 1e-12);
}

// Trace visibility = probe.hidden, undoable.
{
  await page.locator('[data-testid=wave-row]').nth(2).locator('[data-testid=wave-visible]').click();
  await page.waitForTimeout(150);
  const hidden = await page.evaluate(() => window.__schematic.getState().doc.probes.filter((p) => p.hidden).length);
  check('unticking a trace hides it (probe.hidden saved)', hidden === 1 && (await traceCount()) === 2);
  check('hiding a trace does not rerun the simulation', (await page.locator('[data-testid=wave-status]').getAttribute('data-state')) === 'done');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(150);
  check('undo shows it again', (await traceCount()) === 3);
}

// Duration: document data, undoable, reruns.
{
  const f = page.locator('[data-testid=wave-duration]');
  await f.fill('10m');
  await f.press('Enter');
  await page.waitForTimeout(100);
  const stop = await page.evaluate(() => window.__schematic.getState().doc.simSetup.stop);
  check('Duration 10m is saved as 0.01 s', stop === 0.01, stop);
  check('the new duration reruns', await waitDone());
  check('the time axis shows 10 ms', Math.abs(+(await page.locator('[data-testid=wave-plot]').getAttribute('data-t1')) - 0.01) < 1e-12);
  await f.fill('-5');
  await f.press('Enter');
  await page.waitForTimeout(100);
  check('an invalid duration is refused (field marked, nothing saved)', (await f.getAttribute('aria-invalid')) === 'true' && (await page.evaluate(() => window.__schematic.getState().doc.simSetup.stop)) === 0.01);
  await f.press('Escape');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(100);
  check('undo restores the 20 ms duration', (await page.evaluate(() => window.__schematic.getState().doc.simSetup.stop)) === 0.02);
  await waitDone();
}

// A value edit reruns live.
{
  await page.evaluate(() => {
    const s = window.__schematic.getState();
    s.commit({ ...s.doc, components: s.doc.components.map((c) => (c.ref === 'C1' ? { ...c, value: '2.2u' } : c)) });
  });
  await page.waitForTimeout(50);
  check('editing C1 reruns the transient', await waitDone());
  await page.click('[data-testid=wave-clear-cursors]');
  const p = await plotAt(2.2e-3);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(150);
  const tA = +(await page.locator('[data-testid=wave-cursor-a]').getAttribute('data-t'));
  const v = num((await row('Vc')).a);
  const expected = 5 * (1 - Math.exp(-tA / 2.2e-3));
  check('with C1 = 2.2 µF, Vc(2.2 ms) = 63 % of 5 V', Math.abs(v - expected) < 0.01, `${v} vs ${expected.toFixed(3)}`);
  await page.keyboard.press('Control+z');
  await waitDone();
}
check('no simulation output in the scene (exports)', (await sceneHtml()) === sceneBefore);
await page.click('[data-testid=sim-run]');
check('Stop closes the viewer', (await page.locator('[data-testid=wave-viewer]').count()) === 0);

// ── 2. Waveform sources: dialog editing ──
await load('14-waveform-sources');
await page.evaluate(() => {
  const s = window.__schematic.getState();
  s.setDialog({ type: 'props', id: s.doc.components.find((c) => c.ref === 'V1').id });
});
await page.waitForTimeout(200);
check('the Properties dialog shows the waveform fields', await page.locator('[data-testid=props-wave]').isVisible());
await page.screenshot({ path: `${OUT}/4-wave-dialog.png` });
await page.fill('[data-testid=props-wave-frequency]', '0');
await page.waitForTimeout(50);
check('an invalid frequency is an error and blocks OK', (await page.locator('[data-testid=props-wave-errors]').isVisible()) && (await page.locator('[data-testid=props-ok]').isDisabled()));
await page.fill('[data-testid=props-wave-frequency]', '1k');
await page.click('[data-testid=props-ok]');
await page.waitForTimeout(150);
{
  const v1 = await page.evaluate(() => window.__schematic.getState().doc.components.find((c) => c.ref === 'V1'));
  check('OK stores the waveform (1 kHz is the default: not stored; other fields kept)', v1.config?.wave && !('frequency' in v1.config.wave) && v1.config.wave.amplitude === 2, JSON.stringify(v1.config));
  check('the value text follows the waveform', v1.value === 'SINE 2 V +1 V 1 kHz', v1.value);
}
await page.click('[data-testid=sim-run]');
check('waveform sources run', await waitDone());
await page.click('[data-testid=wave-fit]');
{
  const r = await row('Sine');
  check('Sine: measured 1 kHz, 4 V peak-peak', /^1\.000 kHz$/.test(r.freq) && /^4\.000 V$/.test(r.pp), JSON.stringify(r));
  const sq = await row('Square');
  check('Square: measured 1 kHz', /^1\.000 kHz$/.test(sq.freq), JSON.stringify(sq));
}
await page.screenshot({ path: `${OUT}/5-wave-sources.png` });

// DC analysis with waveform sources: value at t = 0 and a note; the viewer closes.
await page.selectOption('[data-testid=sim-analysis]', 'dc');
await page.waitForTimeout(400);
check('switching to DC closes the viewer', (await page.locator('[data-testid=wave-viewer]').count()) === 0);
check('the analysis is document data (undoable)', (await page.evaluate(() => window.__schematic.getState().doc.simSetup?.analysis ?? 'dc')) === 'dc');
{
  const codes = await page.evaluate(() => [...document.querySelectorAll('[data-testid=sim-diagnostic]')].map((e) => e.getAttribute('data-code')));
  check('DC notes that waveform sources use their t = 0 value', codes.includes('sim-wave-dc'), codes.join(' '));
  check('DC: the sine source reads its t = 0 value (offset 1 V)', (await tag('Sine')) === '1.000 V', await tag('Sine'));
}
await page.keyboard.press('Control+z');
await page.waitForTimeout(300);
check('undo returns to Transient and the viewer', await page.locator('[data-testid=wave-viewer]').isVisible());
await waitDone();
await page.click('[data-testid=sim-run]');

// ── 3. RLC and rectifier screenshots ──
await load('13-rlc-series');
await page.click('[data-testid=sim-run]');
check('RLC runs', await waitDone());
await page.screenshot({ path: `${OUT}/6-rlc.png` });
await page.click('[data-testid=sim-run]');
await load('15-half-wave-rectifier');
await page.click('[data-testid=sim-run]');
check('rectifier runs', await waitDone());
await page.screenshot({ path: `${OUT}/7-rectifier.png` });

// ── 4. Errors and responsiveness ──
{
  // Far too many points: reported, partial waveforms kept.
  await page.evaluate(() => {
    const s = window.__schematic.getState();
    s.commit({ ...s.doc, simSetup: { analysis: 'tran', stop: 10, maxStep: 1e-5 } });
  });
  let progressSeen = false;
  let maxLag = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 30000) {
    const s0 = Date.now();
    const st = await page.evaluate(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state'));
    maxLag = Math.max(maxLag, Date.now() - s0);
    if (st === 'running' && (await page.locator('[data-testid=wave-progress]').count())) progressSeen = true;
    if (st === 'failed' || st === 'done') break;
    await page.waitForTimeout(100);
  }
  check('a long run shows progress', progressSeen);
  check('the editor stays responsive during the run', maxLag < 250, `${maxLag} ms`);
  const codes = await page.evaluate(() => [...document.querySelectorAll('[data-testid=sim-diagnostic]')].map((e) => `${e.getAttribute('data-severity')}:${e.getAttribute('data-code')}`));
  check('too many points is reported as an error with the time reached', codes.includes('error:sim-tran-failed') && /Stopped at/.test(await statusText()), `${codes.join(' ')} · ${await statusText()}`);
  check('waveforms up to that time are still shown', (await traceCount()) === 3);
  await page.screenshot({ path: `${OUT}/8-too-many-points.png` });

  // A newer edit cancels a run in progress.
  await page.evaluate(() => {
    const s = window.__schematic.getState();
    s.commit({ ...s.doc, simSetup: { analysis: 'tran', stop: 5, maxStep: 1e-4 } });
  });
  await page.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'running', null, { timeout: 3000 }).catch(() => {});
  await page.evaluate(() => {
    const s = window.__schematic.getState();
    s.commit({ ...s.doc, simSetup: { analysis: 'tran', stop: 0.1 } });
  });
  check('a newer edit cancels the run and the new one finishes', await waitDone(8000), await statusText());
  await page.click('[data-testid=sim-run]');
}

check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
