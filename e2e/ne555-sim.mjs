// EIM Schematic Lite V2: an NE555 astable built in the browser from the Standard Library (Microsoft
// Edge via playwright-core). Optional and self-contained, like sim.mjs: install with `npm install`.
//   1. start the app:  npm run dev -- --port 4317
//   2. run:            cd e2e && npm run ne555-sim
// usage: node ne555-sim.mjs <baseUrl> <outputDir>
// Parts are placed from the sidebar, wired with the wire tool, valued in Properties and probed
// with the probe tool; DC and transient runs; "Edit pins…" without a change keeps the model, a real
// pin edit makes a custom IC (clear diagnostic), undo restores it; an existing project reopens and runs.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output/ne555-sim';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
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
await page.evaluate(() => window.__schematic.getState().setView({ zoom: 1, offsetX: 60, offsetY: 40 }));
const scr = async (x, y) => {
  const v = await page.evaluate(() => window.__schematic.getState().view);
  return { x: box.x + x * v.zoom + v.offsetX, y: box.y + y * v.zoom + v.offsetY };
};
const moveTo = async (x, y) => {
  const p = await scr(x, y);
  await page.mouse.move(p.x, p.y, { steps: 2 });
};
const clickAt = async (x, y) => {
  await moveTo(x, y);
  await page.mouse.down();
  await page.mouse.up();
};
const key = async (k) => {
  if (!/^Escape$/.test(k)) await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.keyboard.press(k);
};
const doc = () => page.evaluate(() => window.__schematic.getState().doc);
const comp = (ref) => page.evaluate((r) => window.__schematic.getState().doc.components.find((x) => x.ref === r), ref);
const diag = () => page.evaluate(() => [...document.querySelectorAll('[data-testid=sim-diagnostic]')].map((d) => `${d.getAttribute('data-code')}: ${d.textContent}`));
const running = () => page.evaluate(() => !!document.querySelector('[data-testid=sim-panel]'));
const toggleRun = () => page.click('[data-testid=sim-run]');
const stopSim = async () => {
  if (await running()) await toggleRun();
  await page.waitForTimeout(200);
};
const waitDone = async (ms = 30000) => {
  try {
    await page.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: ms });
    return true;
  } catch {
    return false;
  }
};
const rows = () =>
  page.evaluate(() => {
    const probes = window.__schematic.getState().doc.probes ?? [];
    return Object.fromEntries(
      [...document.querySelectorAll('[data-testid=wave-row]')].map((x) => [
        probes.find((p) => p.id === x.getAttribute('data-probe'))?.label ?? x.getAttribute('data-probe'),
        { pp: x.querySelector('[data-testid=wave-pp]')?.textContent ?? '', f: x.querySelector('[data-testid=wave-freq]')?.textContent ?? '' },
      ]),
    );
  });

async function place(query, id, x, y) {
  await page.fill('[data-testid=sidebar-search]', query);
  await page.waitForTimeout(150);
  await page.click(`[data-testid=search-results] [data-testid="sym-${id}"]`);
  await clickAt(x, y);
  await key('Escape');
  await page.waitForTimeout(80);
}
async function wire(...pts) {
  await moveTo(...pts[0]);
  await key('w');
  for (const p of pts.slice(1)) await clickAt(...p);
  await key('Escape');
  await key('Escape');
}
async function setValue(ref, value) {
  const c = await comp(ref);
  const p = await scr(c.x, c.y);
  await page.mouse.dblclick(p.x, p.y);
  await page.waitForSelector('[data-testid=props-value]');
  await page.fill('[data-testid=props-value]', value);
  await page.click('[data-testid=props-ok]');
  await page.waitForTimeout(100);
}

// ── 1. Build the astable from the Standard Library ──
await place('555', 'ne555', 400, 300);
await place('dc voltage', 'vsource_dc', 150, 300);
await place('resistor', 'resistor_us', 520, 200);
await place('resistor', 'resistor_us', 620, 200);
await place('capacitor', 'capacitor', 300, 450);
await place('ground', 'gnd', 150, 360);
await place('ground', 'gnd', 400, 390);
await place('ground', 'gnd', 250, 470);
await page.fill('[data-testid=sidebar-search]', '');
let d = await doc();
check('placed from the Standard Library: NE555 is the built-in ne555 (no embedded copy)', d.components.find((c) => c.ref === 'U1')?.symbolId === 'ne555' && !d.symbols.ne555, JSON.stringify(d.components.map((c) => c.symbolId)));
// NE555 pins (origin 400, 300): 2 TRIG (340, 280), 6 THR (340, 300), 5 CV (340, 320), 3 OUT (460, 290),
// 7 DIS (460, 310), 8 VCC (390, 230), 4 RST (410, 230), 1 GND (400, 370).
await wire([150, 270], [150, 180], [490, 180], [490, 200]); // V1+ → R1
await wire([390, 230], [390, 180]); // VCC
await wire([410, 230], [410, 180]); // RESET
await wire([550, 200], [590, 200]); // R1 → R2
await wire([460, 310], [570, 310], [570, 200]); // DIS → R1 / R2
await wire([650, 200], [650, 400], [330, 400], [330, 450]); // R2 → C1
await wire([340, 300], [300, 300], [300, 400], [330, 400]); // THR
await wire([340, 280], [300, 280], [300, 300]); // TRIG
await wire([270, 450], [250, 450], [250, 470]); // C1 → GND
await wire([400, 370], [400, 390]); // GND
await wire([150, 330], [150, 360]); // V1− → GND
await setValue('V1', '9V');
await setValue('R1', '1k');
await setValue('R2', '10k');
await setValue('C1', '10u');
d = await doc();
check('wired and valued through the UI', d.wires.length >= 14 && d.components.find((c) => c.ref === 'C1').value === '10u', `${d.wires.length} wires`);
// Probes with the probe tool: the output pin and the timing capacitor.
await page.click('[data-testid=probe-tool]');
await clickAt(460, 290);
await clickAt(330, 450);
await key('Escape');
d = await doc();
check('two voltage probes pinned with the probe tool', (d.probes ?? []).length === 2, JSON.stringify(d.probes));
await page.screenshot({ path: `${OUT}/1-built.png` });

// ── 2. DC: the 555 is modelled (an astable has no DC steady state: the notice says so) ──
await toggleRun();
await page.waitForTimeout(800);
let dg = await diag();
check('DC: no "no simulation model" for the NE555', !dg.some((x) => /no simulation model|sim-unsupported/.test(x)), JSON.stringify(dg));
check('DC: the 555 is recognised as oscillating (sim-timer-dc)', dg.some((x) => x.startsWith('sim-timer-dc')), JSON.stringify(dg));
await stopSim();

// ── 3. Transient ──
await page.selectOption('[data-testid=sim-analysis]', 'tran');
await page.click('[data-testid=sim-setup]');
await page.fill('[data-testid=setup-duration]', '1');
await key('Enter');
await key('Escape');
await toggleRun();
check('transient run finishes', await waitDone());
await page.waitForTimeout(300);
dg = await diag();
check('transient: no "no simulation model"', !dg.some((x) => /no simulation model|sim-unsupported/.test(x)), JSON.stringify(dg));
let r = await rows();
const out = Object.values(r).find((x) => /^7\.\d+ V/.test(x.pp));
check('output swings ≈ 7.5 V (high ≈ Vcc − 1.5 V)', !!out, JSON.stringify(r));
// The first period (C1 charging from 0 V) is longer, so over the whole run the viewer shows no
// frequency ("—"): zoom in on the end of the run with the wheel (anchored at the right edge).
check('whole run: no misleading frequency (first period longer)', Object.values(r).every((x) => x.f === '—'), JSON.stringify(r));
{
  const plot = await page.locator('[data-testid=wave-plot]').boundingBox();
  await page.mouse.move(plot.x + plot.width - 2, plot.y + plot.height / 2);
  for (let i = 0; i < 3; i++) {
    await page.mouse.wheel(0, -100);
    await page.waitForTimeout(150);
  }
}
const t0 = await page.evaluate(() => +document.querySelector('[data-testid=wave-plot]').dataset.t0);
r = await rows();
const freq = Object.values(r).map((x) => parseFloat(x.f)).find((f) => Number.isFinite(f));
check('zoomed to the end of the run', t0 > 0.3, String(t0));
// f ≈ 1.44 / ((R1 + 2 R2) C1) = 6.86 Hz; the functional model gives 6.759 Hz (example 35).
check('oscillates at ≈ 6.8 Hz', Math.abs(freq - 6.76) < 0.1, JSON.stringify(r));
await page.screenshot({ path: `${OUT}/2-transient.png` });
await stopSim();

// ── 4. "Edit pins…" ──
{
  const u1 = await comp('U1');
  const p = await scr(u1.x, u1.y);
  await page.mouse.dblclick(p.x, p.y);
  await page.click('[data-testid=props-edit-pins]');
  await page.click('[data-testid=ic-apply]');
  await page.waitForTimeout(200);
  check('Edit pins… → Apply without a change keeps the Standard Library NE555', (await comp('U1')).symbolId === 'ne555', (await comp('U1')).symbolId);
  await page.mouse.dblclick(p.x, p.y);
  await page.click('[data-testid=props-edit-pins]');
  const nameField = page.locator('[role=dialog] input[value="CV"]').first();
  await nameField.fill('CTRL');
  await page.click('[data-testid=ic-apply]');
  await page.waitForTimeout(200);
  const edited = await comp('U1');
  check('a real pin edit makes a custom IC', edited.symbolId !== 'ne555', edited.symbolId);
  await toggleRun();
  await page.waitForTimeout(800);
  dg = await diag();
  check('… reported as a custom IC without a model, with the NE555 hint', dg.some((x) => /custom IC\) has no simulation model/.test(x) && /NE555 Timer/.test(x)), JSON.stringify(dg));
  await stopSim();
  await key('Control+z');
  await page.waitForTimeout(200);
  check('undo → the NE555 again', (await comp('U1')).symbolId === 'ne555');
}

// ── 5. An existing project ──
{
  const file = fileURLToPath(new URL('../examples/v2/23-555-astable.schematic.json', import.meta.url));
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
  await fc.setFiles(file);
  await page.waitForTimeout(500);
  check('existing project opens with its NE555', (await doc()).components.some((c) => c.symbolId === 'ne555'));
  await toggleRun();
  check('… and runs', await waitDone());
  await page.waitForTimeout(300);
  dg = await diag();
  check('… without "no simulation model"', !dg.some((x) => /no simulation model|sim-unsupported/.test(x)), JSON.stringify(dg));
  await stopSim();
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
const failed = results.filter((x) => !x.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
await browser.close();
process.exit(failed.length ? 1 : 0);
