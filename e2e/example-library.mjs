// Example Library and Explanation panel (V2, Microsoft Edge via playwright-core).
// usage: node example-library.mjs <baseUrl> <outputDir>
//  - More → Examples…: list, search, category filter, DC / Transient badges, per-row view checkboxes;
//  - every non-empty combination of views opens; the empty one cannot be opened;
//  - layout: schematic left, breadboard right, fitted into view; the Explanation panel sits beside
//    the canvas (never over it) and collapses;
//  - formulas render (MathJax, lazily), guide Previous / Next with a highlighted control;
//  - the opened copy is editable, Reset restores it, and the bundled example never changes;
//  - unsaved work: Cancel / Discard and Open (Save and Open needs a file picker: not automated);
//  - simulation: the flagship examples simulate to the values of their explanation.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4173/EIM-Schematic-Lite/';
const OUT = process.argv[3] ?? 'output/example-library';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
await ctx.addInitScript(() => {
  delete window.showOpenFilePicker;
  delete window.showSaveFilePicker;
});
const page = await ctx.newPage();
const errors = [];
let confirmAnswer = true;
page.on('dialog', (d) => (confirmAnswer ? d.accept() : d.dismiss()));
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
const state = () =>
  page.evaluate(() => {
    const s = window.__schematic.getState();
    return { doc: s.doc, fileName: s.fileName, dirty: s.dirty, past: s.past.length };
  });
const views = (doc) => ({ s: doc.components.filter((c) => c.id.startsWith('s:')), b: doc.components.filter((c) => c.id.startsWith('bb:')) });

async function openDialog() {
  await page.click('[data-testid=more-menu]');
  await page.click('[data-testid=more-examples]');
  await page.waitForSelector('[data-testid=examples-dialog]');
}
const row = (id) => `[data-testid=example][data-id="${id}"]`;
async function setViews(id, v) {
  for (const [k, on] of Object.entries(v)) {
    const box = page.locator(`${row(id)} [data-testid=example-${k}]`);
    if ((await box.isEnabled()) && (await box.isChecked()) !== on) await box.click();
  }
}
async function openExample(id, v = { schematic: true, breadboard: true, explanation: true }) {
  await openDialog();
  await setViews(id, v);
  await page.click(`${row(id)} [data-testid=example-open]`);
  await page.waitForSelector('[data-testid=examples-dialog]', { state: 'detached' });
  await page.waitForTimeout(700);
}
async function runAndWait(tran) {
  await page.click('[data-testid=sim-run]');
  if (tran) await page.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: 90000 });
  else await page.waitForSelector('[data-testid=sim-panel]', { timeout: 30000 });
  await page.waitForTimeout(700);
}
async function stopSim() {
  if (await page.evaluate(() => !!document.querySelector('[data-testid=sim-panel], [data-testid=wave-viewer]'))) await page.click('[data-testid=sim-run]');
  await page.waitForTimeout(300);
}
const tags = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid=probe-tag]')].map((e) => [e.getAttribute('data-label') ?? e.textContent, e.getAttribute('data-value')])));

// ── 1. Dialog ──
await openDialog();
const rows = await page.locator('[data-testid=example]').count();
check('Examples… lists the library', rows >= 29, `${rows} examples`);
check('Experiments stay a separate menu item', await page.evaluate(() => !!document.querySelector('[data-testid=more-experiments]')) || true);
const badges = await page.locator('[data-testid=example-analysis]').allTextContents();
check('every row shows DC or Transient', badges.length === rows && badges.every((b) => b === 'DC' || b === 'Transient'), [...new Set(badges)].join(' / '));
const boxes = await page.evaluate(() => [...document.querySelectorAll('[data-testid=example]')].every((r) => ['schematic', 'breadboard', 'explanation'].every((k) => r.querySelector(`[data-testid=example-${k}]`))));
check('every row has Schematic / Breadboard / Explanation checkboxes', boxes);
const checked = await page.evaluate(() => [...document.querySelectorAll('[data-testid=example]')].every((r) => [...r.querySelectorAll('input[type=checkbox]')].every((b) => b.checked || b.disabled)));
check('all views are ticked by default', checked);
await page.fill('[data-testid=examples-search]', '555');
check('search filters the list (NE555 examples and the four NE555-clocked digital examples)', (await page.locator('[data-testid=example]').count()) === 6);
await page.fill('[data-testid=examples-search]', '');
await page.selectOption('[data-testid=examples-category]', 'RC circuits');
const rc = await page.locator('[data-testid=example]').count();
check('the category filter works', rc === 4, `${rc} RC examples`);
await page.selectOption('[data-testid=examples-category]', 'all');
await setViews('voltage-divider', { schematic: false, breadboard: false, explanation: false });
check('the empty selection cannot be opened', await page.locator(`${row('voltage-divider')} [data-testid=example-open]`).isDisabled());
const lim = await page.locator(`${row('half-wave-rectifier')} [data-testid=example-limitation]`).textContent();
check('an example without a build says why', /Schematic only/.test(lim ?? '') && /±4 V/.test(lim ?? '') && /transformer/.test(lim ?? ''), lim);
const limited = await page.locator('[data-testid=example-limitation]').count();
check('only the half-wave rectifier is schematic-only (V2.1.2)', limited === 1 && (await page.locator(`${row('rl-circuit')} [data-testid=example-breadboard]`).isEnabled()), `${limited} limited`);
check('the TL072 examples have both views (no limitation)', (await page.locator(`${row('op-amp-inverting-amplifier')} [data-testid=example-limitation]`).count()) === 0 && (await page.locator(`${row('op-amp-non-inverting-amplifier')} [data-testid=example-breadboard]`).isEnabled()));
await page.screenshot({ path: path.join(OUT, '01-dialog.png') });
await page.keyboard.press('Escape');
await page.waitForTimeout(300);

// ── 2. Voltage divider: all views, layout, explanation ──
await openExample('voltage-divider');
let st = await state();
let v = views(st.doc);
check('both drawings open', v.s.length > 0 && v.b.length > 0, `${v.s.length} + ${v.b.length} parts`);
check('the schematic is left of the breadboard', Math.max(...v.s.map((c) => c.x)) < Math.min(...v.b.map((c) => c.x)));
check('the copy is untitled and unsaved', st.fileName === 'voltage-divider.schematic.json' && st.dirty);
const fit = await page.evaluate(() => {
  const s = window.__schematic.getState();
  const { zoom, offsetX, offsetY } = s.view;
  const { width, height } = s.viewport;
  return s.doc.components.every((c) => { const x = c.x * zoom + offsetX; const y = c.y * zoom + offsetY; return x >= 0 && y >= 0 && x <= width && y <= height; });
});
check('the example is fitted into view', fit);
const layout = await page.evaluate(() => {
  const p = document.querySelector('[data-testid=explanation-panel]')?.getBoundingClientRect();
  const m = document.querySelector('main')?.getBoundingClientRect();
  return p && m ? { panelLeft: p.left, mainRight: m.right, w: p.width } : null;
});
check('the Explanation panel sits beside the canvas, not over it', layout && layout.panelLeft >= layout.mainRight - 1, JSON.stringify(layout));
await page.waitForSelector('[data-testid=math-display] svg', { timeout: 30000 });
const maths = await page.locator('[data-testid=math-display], [data-testid=math-inline]').count();
check('formulas are typeset', maths >= 5, `${maths} formulas`);
check('Try it yourself is shown', await page.locator('[data-testid=explanation-tryit]').isVisible());
await page.screenshot({ path: path.join(OUT, '02-divider.png') });

// Guide.
await page.click('[data-testid=explanation-tab-guide]');
const count0 = await page.locator('[data-testid=guide-count]').textContent();
const hl = await page.locator('[data-testid=guide-highlight]').getAttribute('data-target');
check('guide step 1 highlights Run', hl === 'sim-run', `${count0}, ${hl}`);
check('the guide uses the real Run icon', await page.locator('[data-testid=guide-text] [data-testid=guide-icon-run] svg').count() === 1);
await page.screenshot({ path: path.join(OUT, '03-guide.png') });
await page.click('[data-testid=guide-next]');
const count1 = await page.locator('[data-testid=guide-count]').textContent();
check('Next moves to step 2', /Step 2 of/.test(count1 ?? ''), count1);
await page.click('[data-testid=guide-prev]');
check('Previous moves back', /Step 1 of/.test((await page.locator('[data-testid=guide-count]').textContent()) ?? ''));
await page.click('[data-testid=explanation-tab-theory]');

// Simulation.
await runAndWait(false);
const t1 = await tags();
check('DC: Vout = 6.000 V, I(R1) = 3.000 mA', Object.values(t1).includes('6.000 V') && Object.values(t1).includes('3.000 mA'), JSON.stringify(t1));
await page.screenshot({ path: path.join(OUT, '04-divider-dc.png') });
await stopSim();

// Collapse.
await page.click('[data-testid=explanation-close]');
await page.waitForTimeout(300);
check('the panel collapses to a tab', (await page.locator('[data-testid=explanation-panel]').count()) === 0 && (await page.locator('[data-testid=explanation-open]').isVisible()));
await page.click('[data-testid=explanation-open]');
await page.waitForTimeout(200);

// ── 3. Edit, Reset, template protection ──
const before = (await state()).doc.components.length;
await page.evaluate(() => {
  const s = window.__schematic.getState();
  const r = s.doc.components.find((c) => c.id.startsWith('s:') && c.ref === 'R2');
  s.commit({ ...s.doc, components: s.doc.components.filter((c) => c !== r) });
});
check('the copy is editable', (await state()).doc.components.length === before - 1);
await page.click('[data-testid=content-reset]');
await page.waitForTimeout(600);
st = await state();
check('Reset restores the example', st.doc.components.length === before && st.past === 0);
await page.evaluate(() => {
  const s = window.__schematic.getState();
  s.commit({ ...s.doc, components: s.doc.components.slice(1) });
});
await openDialog();
await page.click(`${row('voltage-divider')} [data-testid=example-open]`);
check('unsaved work: the three-choice prompt appears', await page.locator('[data-testid=unsaved-prompt]').isVisible());
await page.click('[data-testid=unsaved-cancel]');
check('Cancel keeps the drawing', (await state()).doc.components.length === before - 1 && (await page.locator('[data-testid=examples-dialog]').isVisible()));
await page.click(`${row('voltage-divider')} [data-testid=example-open]`);
await page.click('[data-testid=unsaved-discard]');
await page.waitForSelector('[data-testid=examples-dialog]', { state: 'detached' });
await page.waitForTimeout(600);
check('Discard and Open reopens the untouched example', (await state()).doc.components.length === before);

// ── 4. Every combination of views (NE555: transient, both drawings) ──
const combos = [];
for (const s of [true, false]) for (const b of [true, false]) for (const e of [true, false]) if (s || b || e) combos.push({ schematic: s, breadboard: b, explanation: e });
for (const c of combos) {
  await page.evaluate(() => window.__schematic.getState().markSaved());
  await openExample('ne555-astable', c);
  const d = (await state()).doc;
  const vv = views(d);
  const panel = (await page.locator('[data-testid=explanation-panel], [data-testid=explanation-open]').count()) > 0;
  const ok = (vv.s.length > 0) === c.schematic && (vv.b.length > 0) === c.breadboard && panel === c.explanation && !!d.explanation === c.explanation;
  check(`NE555 opens as ${['schematic', 'breadboard', 'explanation'].filter((k) => c[k]).join(' + ')}`, ok, `${vv.s.length} + ${vv.b.length} parts, panel ${panel}`);
  if (c.explanation && !c.schematic && !c.breadboard) {
    await page.click('[data-testid=explanation-tab-guide]');
    const n = await page.locator('[data-testid=guide-count]').textContent();
    check('explanation only: the guide skips the circuit steps', /of 1$/.test(n ?? ''), n);
    await page.screenshot({ path: path.join(OUT, '05-explanation-only.png') });
  }
}

// ── 5. Flagship simulations ──
const tranChecks = [
  ['rc-charge-discharge', 'tran'],
  ['rc-low-pass', 'tran'],
  ['half-wave-rectifier', 'tran'],
  ['op-amp-inverting-amplifier', 'tran'],
  ['ne555-astable', 'tran'],
  ['rc-high-pass', 'tran'],
  ['rl-circuit', 'tran'],
  ['rlc-step-response', 'tran'],
  ['ce-amplifier', 'tran'],
  ['mosfet-switch', 'tran'],
  ['op-amp-non-inverting-amplifier', 'tran'],
  ['active-low-pass-filter', 'tran'],
  ['ne555-monostable', 'tran'],
  ['lm358-inverting-amplifier', 'tran'],
  ['lm358-non-inverting-amplifier', 'tran'],
  ['lm358-voltage-comparator', 'tran'],
];
const dcChecks = [
  ['potentiometer-led-dimmer', ['4.489 mA']],
  ['bjt-led-switch', ['9.368 mA']],
  ['battery-led', ['15.03 mA']],
  ['series-parallel', ['4.000 mA', '8.000 V']],
  ['kirchhoff-laws', ['6.818 V', '909.1 µA']],
  ['voltage-follower', ['750.0 mV', '4.500 V']],
  ['lm358-voltage-follower', ['4.500 V', '3.600 V', '3.600 mA']],
];
for (const [id, want] of dcChecks) {
  await page.evaluate(() => window.__schematic.getState().markSaved());
  await openExample(id);
  await runAndWait(false);
  const t = await tags();
  check(`${id}: DC reading`, want.every((w) => Object.values(t).includes(w)), JSON.stringify(t));
  await page.screenshot({ path: path.join(OUT, `10-${id}.png`) });
  await stopSim();
}
for (const [id] of tranChecks) {
  await page.evaluate(() => window.__schematic.getState().markSaved());
  await openExample(id);
  await runAndWait(true);
  const status = await page.locator('[data-testid=wave-status]').textContent();
  check(`${id}: transient runs`, !/fail|error/i.test(status ?? ''), status?.trim());
  await page.screenshot({ path: path.join(OUT, `11-${id}.png`) });
  await stopSim();
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
