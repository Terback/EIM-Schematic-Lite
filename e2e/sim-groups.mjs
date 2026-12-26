// Simulation panel groups (V2.2.1, Microsoft Edge via playwright-core).
// usage: node e2e/sim-groups.mjs <baseUrl> <outputDir>
//  - an example opened with both views shows a Schematic group then a Breadboard group, each with
//    its own MEGO / instruments and controls and no "· schematic" / "· breadboard" suffix;
//  - collapsing a group hides only its rows; pressing the breadboard's push button presses only it;
//  - the same example opened with one view shows one plain list without group headers;
//  - at every Interface Scale (80 … 200 %) no part name overlaps its controls, no row is wider than
//    the panel and every control stays inside the panel (screenshots panel-<scale>.png).
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4173/EIM-Schematic-Lite/';
const OUT = process.argv[3] ?? 'output/sim-groups';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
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
await page.waitForFunction(() => Object.keys(window.__schematic?.getState().officialLibrary ?? {}).length > 0, null, { timeout: 30000 });
await page.waitForTimeout(800);

const row = (id) => `[data-testid=example][data-id="${id}"]`;
async function openExample(id, v) {
  await page.evaluate(() => window.__schematic.getState().markSaved());
  await page.click('[data-testid=more-menu]');
  await page.click('[data-testid=more-examples]');
  await page.waitForSelector('[data-testid=examples-dialog]');
  await page.fill('[data-testid=examples-search]', '').catch(() => {});
  for (const [k, on] of Object.entries(v)) {
    const box = page.locator(`${row(id)} [data-testid=example-${k}]`);
    if ((await box.isChecked()) !== on) await box.click();
  }
  await page.click(`${row(id)} [data-testid=example-open]`);
  await page.waitForSelector('[data-testid=examples-dialog]', { state: 'detached' });
  await page.waitForTimeout(600);
}
const running = () => page.evaluate(() => !!document.querySelector('[data-testid=sim-panel]'));
async function run() {
  if (!(await running())) await page.click('[data-testid=sim-run]');
  await page.waitForSelector('[data-testid=sim-panel]', { timeout: 30000 });
  await page.waitForTimeout(600);
}
async function stop() {
  if (await running()) await page.click('[data-testid=sim-run]');
  await page.waitForTimeout(300);
}
const setScale = async (pct) => {
  await page.click('[data-testid=more-menu]');
  await page.click(`[data-testid=ui-scale-${pct}]`);
  await page.click('[data-testid=more-menu]');
  await page.waitForTimeout(300);
};
const groups = () => page.$$eval('[data-testid=sim-group]', (gs) => gs.map((g) => ({
  view: g.getAttribute('data-view'),
  parts: [...g.querySelectorAll('[data-testid=sim-control], [data-testid=inst-control]')].map((r) => r.getAttribute('data-part')),
  models: [...g.querySelectorAll('[data-testid=inst-control]')].map((r) => r.getAttribute('data-model')),
  text: g.textContent,
})));

/** Layout problems in the panel: name / control overlaps, rows wider than the panel, controls outside it. */
const layoutProblems = () => page.evaluate(() => {
  const out = [];
  const panel = document.querySelector('[data-testid=sim-panel]');
  const pr = panel.getBoundingClientRect();
  const over = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  for (const r of panel.querySelectorAll('[data-testid=sim-control], [data-testid=inst-control]')) {
    const name = r.querySelector('span');
    const nr = name.getBoundingClientRect();
    const ctrls = [...r.querySelectorAll('button, input, select')].map((e) => e.getBoundingClientRect()).filter((x) => x.width > 0);
    for (const c of ctrls) {
      if (over(nr, c)) out.push(`${r.getAttribute('data-part')}: name overlaps a control`);
      if (c.left < pr.left - 0.5 || c.right > pr.right + 0.5) out.push(`${r.getAttribute('data-part')}: control outside the panel`);
    }
    if (name.scrollWidth > name.clientWidth + 1 && !name.title) out.push(`${r.getAttribute('data-part')}: name cut without a tooltip`);
    if (r.scrollWidth > r.clientWidth + 1) out.push(`${r.getAttribute('data-part')}: row wider than the panel`);
  }
  for (const t of panel.querySelectorAll('[data-testid=sim-group-toggle]')) {
    const tr = t.getBoundingClientRect();
    if (tr.right > pr.right + 0.5) out.push('group header outside the panel');
  }
  return out;
});

// ── 1. Both views ──
await openExample('push-button-toggle', { schematic: true, breadboard: true, explanation: false });
await run();
let g = await groups();
check('both views: Schematic group then Breadboard group', JSON.stringify(g.map((x) => x.view)) === '["schematic","breadboard"]', g.map((x) => x.view).join(', '));
check('each group has its own MEGO and push button', g.length === 2 && g.every((x) => x.models.includes('mego') && x.parts.includes('S1')), g.map((x) => x.parts.join(' ')).join(' | '));
check('no view suffixes inside the groups', g.every((x) => !/· (schematic|breadboard)/.test(x.text)));
const ids = await page.evaluate(() => window.__schematic.getState().doc.components.filter((c) => c.ref === 'S1').map((c) => c.id));
const btn = page.locator('[data-view=breadboard] [data-part=S1] [data-testid=button-press]');
await btn.scrollIntoViewIfNeeded();
const box = await btn.boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.down();
await page.waitForTimeout(250);
const pressed = await page.evaluate(() => [...(window.__sim?.getState().pressed ?? [])]).catch(() => null);
const schemText = await page.locator('[data-view=schematic] [data-part=S1] [data-testid=button-press]').textContent();
check('holding the breadboard S1 presses only it', (await btn.textContent()) === 'Pressed' && schemText === 'Hold to press', `${await btn.textContent()} / ${schemText}${pressed ? ` · ${pressed.join(',')}` : ''}`);
await page.mouse.up();
await page.waitForTimeout(250);
check('releasing it returns to Hold to press (momentary)', (await btn.textContent()) === 'Hold to press');
check('the two S1 are different parts', ids.length === 2 && ids[0] !== ids[1], ids.join(', '));
await page.click('[data-view=schematic] [data-testid=sim-group-toggle]');
g = await groups();
check('collapsing Schematic hides only its rows', g[0].parts.length === 0 && g[1].parts.includes('S1'));
await page.click('[data-view=schematic] [data-testid=sim-group-toggle]');

for (const pct of [80, 100, 125, 150, 175, 200]) {
  await setScale(pct);
  const p = await layoutProblems();
  check(`Interface Scale ${pct} %: no overlaps, everything inside the panel`, p.length === 0, p.slice(0, 4).join('; '));
  await page.locator('[data-testid=sim-panel]').screenshot({ path: path.join(OUT, `panel-toggle-${pct}.png`) });
}
await setScale(100);
await stop();

// ── 2. Instruments in both views ──
await openExample('lm358-inverting-amplifier', { schematic: true, breadboard: true, explanation: false });
await run();
g = await groups();
check('LM358 example: MEGO, VEGO and Zoolark in each group', g.length === 2 && g.every((x) => ['mego', 'vego', 'zoolark'].every((m) => x.models.includes(m))), g.map((x) => x.models.join(' ')).join(' | '));
for (const pct of [80, 100, 150, 200]) {
  await setScale(pct);
  const p = await layoutProblems();
  check(`LM358 at ${pct} %: no overlaps, everything inside the panel`, p.length === 0, p.slice(0, 4).join('; '));
  await page.locator('[data-testid=sim-panel]').screenshot({ path: path.join(OUT, `panel-lm358-${pct}.png`) });
}
await setScale(100);
await stop();

// ── 3. One view ──
await openExample('push-button-toggle', { schematic: false, breadboard: true, explanation: false });
await run();
g = await groups();
check('one view: one plain list, no group header', g.length === 1 && g[0].view === 'all' && (await page.locator('[data-testid=sim-group-toggle]').count()) === 0, g.map((x) => x.view).join(', '));
check('one view: Instruments and Controls headings', /Instruments/.test(g[0]?.text ?? '') && /Controls/.test(g[0]?.text ?? ''));
await page.locator('[data-testid=sim-panel]').screenshot({ path: path.join(OUT, 'panel-single.png') });
await stop();

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
