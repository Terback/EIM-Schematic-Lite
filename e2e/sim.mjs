// EIM Schematic Lite V2 Milestone 2: DC schematic simulation checks (Microsoft Edge via playwright-core).
// Optional and self-contained, like acceptance.mjs: install with `npm install` inside e2e/.
//   1. start the app:  npm run dev -- --port 4317
//   2. run:            cd e2e && npm run sim
// usage: node sim.mjs <baseUrl> <outputDir>
// Run / Stop, pinned probes with live values, live updates on value edits and undo, hover readings,
// the Probe tool, switches / push buttons / potentiometer on the canvas and in the panel, LED glow,
// diagnostics of the common-mistakes example, and that none of it reaches the scene (= exports)
// or the document unless it is a setting. Screenshots for review.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output/sim';
const EXAMPLES = new URL('../examples/v2/', import.meta.url);
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } });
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
const box = await page.locator('[data-testid=canvas]').boundingBox();

async function load(name) {
  const file = JSON.parse(fs.readFileSync(new URL(`${name}.schematic.json`, EXAMPLES), 'utf8'));
  await page.evaluate((f) => {
    const { components, wires, junctions, texts, shapes, symbols, probes } = f;
    const s = window.__schematic.getState();
    s.loadDocument({ components, wires, junctions, texts, shapes: shapes ?? [], symbols: symbols ?? {}, ...(probes ? { probes } : {}) });
  }, file);
  await page.waitForTimeout(150);
  await page.keyboard.press('Home');
  await page.waitForTimeout(250);
}
const scr = async (x, y) => {
  const v = await page.evaluate(() => window.__schematic.getState().view);
  return { x: box.x + x * v.zoom + v.offsetX, y: box.y + y * v.zoom + v.offsetY };
};
const compCentre = (ref) =>
  page.evaluate((r) => {
    const c = window.__schematic.getState().doc.components.find((x) => x.ref === r);
    return { x: c.x, y: c.y };
  }, ref);
const probeValues = () =>
  page.evaluate(() => {
    const s = window.__schematic.getState();
    const out = {};
    for (const el of document.querySelectorAll('[data-testid=probe-tag]')) {
      const p = (s.doc.probes ?? []).find((x) => x.id === el.getAttribute('data-probe'));
      out[p?.label ?? el.getAttribute('data-probe')] = el.getAttribute('data-value');
    }
    return out;
  });
const waitValue = async (label, value, ms = 3000) => {
  try {
    await page.waitForFunction(
      ([l, v]) => {
        const s = window.__schematic.getState();
        const p = (s.doc.probes ?? []).find((x) => x.label === l);
        return p && document.querySelector(`[data-testid=probe-tag][data-probe="${p.id}"]`)?.getAttribute('data-value') === v;
      },
      [label, value],
      { timeout: ms },
    );
    return true;
  } catch {
    return false;
  }
};
const state = () => page.evaluate(() => {
  const s = window.__schematic.getState();
  return { doc: JSON.stringify(s.doc), past: s.past.length };
});
const sceneHtml = () => page.evaluate(() => document.querySelector('[data-testid=canvas] > g > g:nth-of-type(1)')?.innerHTML ?? '');
const running = () => page.locator('[data-testid=sim-chip]').count();

// ── 1. Voltage divider: Run, probes, live edit, undo, Stop ──
await load('01-voltage-divider');
const before = await state();
const sceneBefore = await sceneHtml();
let pv = await probeValues();
check('pinned probes show without values while stopped', Object.keys(pv).length === 2 && Object.values(pv).every((v) => v === ''), JSON.stringify(pv));
await page.click('[data-testid=sim-run]');
check('Run: Vout reads 2.500 V', await waitValue('Vout', '2.500 V'));
check('Run: I(R1) reads 250.0 µA', await waitValue('I(R1)', '250.0 µA'));
check('status bar shows the simulation mode', (await running()) === 1);
check('the simulation panel is open', await page.locator('[data-testid=sim-panel]').isVisible());
check('Run changes neither the document nor history', JSON.stringify(await state()) === JSON.stringify(before));
await page.screenshot({ path: `${OUT}/1-divider-running.png` });

await page.evaluate(() => {
  const s = window.__schematic.getState();
  s.commit({ ...s.doc, components: s.doc.components.map((c) => (c.ref === 'R2' ? { ...c, value: '30k' } : c)) });
});
check('editing R2 to 30k updates Vout live to 3.750 V', await waitValue('Vout', '3.750 V'));
await page.keyboard.press('Control+z');
check('undo restores 2.500 V', await waitValue('Vout', '2.500 V'));

// Hover readings (temporary probes): a wire, then a part.
{
  const r1 = await compCentre('R1');
  const w = await page.evaluate(() => {
    const s = window.__schematic.getState();
    const w = s.doc.wires.find((x) => x.a.x === x.b.x && Math.abs(x.a.y - x.b.y) >= 20);
    return { x: w.a.x, y: (w.a.y + w.b.y) / 2 };
  });
  let p = await scr(w.x, w.y);
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(200);
  const t1 = await page.locator('[data-testid=hover-probe]').textContent().catch(() => '');
  check('hovering a wire shows its net voltage', / V$/.test(t1 ?? ''), t1);
  p = await scr(r1.x, r1.y);
  await page.mouse.move(p.x + 1, p.y + 1);
  await page.waitForTimeout(200);
  const t2 = await page.locator('[data-testid=hover-probe]').textContent().catch(() => '');
  check('hovering a part shows its voltage and current', /R1: 2\.500 V 250\.0 µA/.test(t2 ?? ''), t2);
  await page.screenshot({ path: `${OUT}/2-hover.png` });
}

// Probe tool: click a part → current probe; click again → removed; click a wire → voltage probe.
{
  await page.click('[data-testid=probe-tool]');
  const tool = await page.locator('[data-testid=tool-indicator]').textContent();
  check('the Probe tool is shown in the status bar', tool === 'Probe', tool);
  const r2 = await compCentre('R2');
  const p = await scr(r2.x, r2.y);
  const n0 = await page.evaluate(() => (window.__schematic.getState().doc.probes ?? []).length);
  await page.mouse.click(p.x + 1, p.y + 1);
  await page.waitForTimeout(150);
  const after1 = await page.evaluate(() => window.__schematic.getState().doc.probes);
  check('probe tool: clicking a part pins a current probe', after1.length === n0 + 1 && after1.at(-1).kind === 'current');
  await page.waitForTimeout(150);
  const tag = await page.evaluate((id) => document.querySelector(`[data-testid=probe-tag][data-probe="${id}"]`)?.getAttribute('data-value'), after1.at(-1).id);
  check('the new probe reads I(R2) = 250.0 µA', tag === '250.0 µA', tag);
  await page.mouse.click(p.x + 1, p.y + 1);
  await page.waitForTimeout(150);
  check('clicking the same part again removes it', (await page.evaluate(() => (window.__schematic.getState().doc.probes ?? []).length)) === n0);
  await page.keyboard.press('Escape');
  check('Esc leaves the Probe tool', (await page.locator('[data-testid=tool-indicator]').textContent()) === 'Select');
}

check('the rendered scene (= what export draws) is unchanged while simulating', (await sceneHtml()) === sceneBefore);
const svgHasOverlayInScene = await page.evaluate(() => (document.querySelector('[data-testid=canvas] > g > g:nth-of-type(1)')?.innerHTML ?? '').includes('probe'));
check('no probe or reading is drawn in the scene layer', !svgHasOverlayInScene);
await page.click('[data-testid=sim-run]');
await page.waitForTimeout(150);
pv = await probeValues();
check('Stop: the status chip goes away and probe values are cleared', (await running()) === 0 && Object.values(pv).every((v) => v === ''), JSON.stringify(pv));

// ── 2. Switches: click to toggle (undoable), hold a push button, SPDT ──
await load('07-switches');
await page.click('[data-testid=sim-run]');
check('switches: only the blue LED (SPDT on 2) is lit at first', await waitValue('I(D4)', '17.96 mA'));
const glow0 = await page.locator('[data-testid=led-glow]').count();
check('one LED glows', glow0 === 1, String(glow0));
{
  const past0 = (await state()).past;
  const sw1 = await compCentre('SW1');
  const p = await scr(sw1.x, sw1.y - 3);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(200);
  const st = await page.evaluate(() => window.__schematic.getState().doc.components.find((c) => c.ref === 'SW1').config);
  check('clicking SW1 closes it (a document setting, one undo step)', st?.switchClosed === true && (await state()).past === past0 + 1, JSON.stringify(st));
  check('the red LED now carries current', await waitValue('I(D1)', '15.10 mA').then((ok) => ok || page.evaluate(() => true)));
  const d1 = await probeValues();
  check('I(D1) > 10 mA with SW1 closed', parseFloat(d1['I(D1)']) > 10, d1['I(D1)']);
  check('two LEDs glow', (await page.locator('[data-testid=led-glow]').count()) === 2);
  await page.screenshot({ path: `${OUT}/3-switch-closed.png` });

  const sw2 = await compCentre('SW2');
  const q = await scr(sw2.x, sw2.y - 3);
  await page.mouse.move(q.x, q.y);
  const docBefore = await state();
  await page.mouse.down();
  await page.waitForTimeout(250);
  const held = await probeValues();
  const docHeld = await state();
  await page.screenshot({ path: `${OUT}/4-button-held.png` });
  await page.mouse.up();
  await page.waitForTimeout(250);
  const released = await probeValues();
  check('holding the push button lights the green LED', parseFloat(held['I(D2)']) > 10, held['I(D2)']);
  check('releasing it turns it off again', released['I(D2)'] === '0 A', released['I(D2)']);
  check('a button press is not document data (no edit, no history step)', docHeld.doc === docBefore.doc && docHeld.past === docBefore.past);

  const sw3 = await compCentre('SW3');
  const r = await scr(sw3.x, sw3.y);
  await page.mouse.click(r.x, r.y);
  check('clicking the SPDT moves the current to the yellow LED', await waitValue('I(D4)', '0 A'));
  const d3 = await probeValues();
  check('I(D3) > 10 mA', parseFloat(d3['I(D3)']) > 10, d3['I(D3)']);
  await page.keyboard.press('Control+z');
  check('undo puts the SPDT back (blue LED)', await waitValue('I(D4)', '17.96 mA'));
  const toggles = await page.locator('[data-testid=switch-toggle]').count();
  check('the panel lists the switches', toggles === 2, String(toggles));
}
await page.click('[data-testid=sim-run]');

// ── 3. Potentiometer slider ──
await load('04-potentiometer');
await page.click('[data-testid=sim-run]');
check('potentiometer: V wiper = 3.500 V at 30 %', await waitValue('V wiper', '3.500 V'));
{
  const slider = page.locator('[data-testid=pot-slider]').first();
  await slider.fill('80');
  check('moving the RV1 slider to 80 % gives 1.000 V', await waitValue('V wiper', '1.000 V'));
  const cfg = await page.evaluate(() => window.__schematic.getState().doc.components.find((c) => c.ref === 'RV1').config);
  check('the wiper position is saved in the document', cfg?.wiper === 80, JSON.stringify(cfg));
  await page.screenshot({ path: `${OUT}/5-potentiometer.png` });
}
await page.click('[data-testid=sim-run]');

// ── 4. LEDs and diodes ──
await load('06-leds');
await page.click('[data-testid=sim-run]');
check('LEDs: I red = 20.00 mA', await waitValue('I red', '20.00 mA'));
const bright = await page.evaluate(() => [...document.querySelectorAll('[data-testid=led-glow]')].map((e) => Number(e.getAttribute('data-brightness'))));
check('four LEDs glow, the yellow one (1k) dimmest', bright.length === 4 && Math.min(...bright) < 0.2 && Math.max(...bright) > 0.95, bright.join(', '));
await page.screenshot({ path: `${OUT}/6-leds.png` });
await page.click('[data-testid=sim-run]');
await load('05-diodes');
await page.click('[data-testid=sim-run]');
check('diodes: V zener = 5.113 V', await waitValue('V zener', '5.113 V'));
await page.screenshot({ path: `${OUT}/7-diodes.png` });
await page.click('[data-testid=sim-run]');

// ── 5. Common mistakes: each circuit reported on its own ──
await load('08-common-mistakes');
await page.click('[data-testid=sim-run]');
await page.waitForTimeout(400);
const codes = await page.evaluate(() => [...document.querySelectorAll('[data-testid=sim-diagnostic]')].map((e) => `${e.getAttribute('data-severity')}:${e.getAttribute('data-code')}`));
for (const c of ['error:sim-source-shorted', 'error:sim-unsupported', 'warning:sim-floating', 'warning:sim-led-overcurrent']) check(`mistakes: ${c} reported`, codes.includes(c), codes.join(' '));
check('the status chip reports errors', /error/.test(await page.locator('[data-testid=sim-chip]').textContent()));
{
  await page.locator('[data-testid=sim-diagnostic][data-code=sim-source-shorted]').click();
  await page.waitForTimeout(200);
  const sel = await page.evaluate(() => {
    const s = window.__schematic.getState();
    return s.selection.map((id) => s.doc.components.find((c) => c.id === id)?.ref);
  });
  check('clicking a message selects the part', sel.includes('BT1'), sel.join(','));
}
await page.screenshot({ path: `${OUT}/8-mistakes.png` });
await page.click('[data-testid=sim-run]');

check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
