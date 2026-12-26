// Digital Electronics Library (V2.2.0, Microsoft Edge via playwright-core).
// usage: node digital.mjs <baseUrl> <outputDir>
//  - library search finds every digital IC's schematic symbol, functional block and DIP package, and
//    the seven-segment display; the Standard Library has a "Digital ICs" category;
//  - Examples… → Digital Circuits & Logic lists the ten examples, each with both views;
//  - every example opens with both views, simulates (DC readings / finished transient) and is
//    screenshotted (design-<id>.png before the run, pair-<id>.png with results);
//  - Push Button Toggle: holding and releasing the real push button on the canvas toggles the LED
//    (runtime only: no document edit, no history step);
//  - Playback replays the Three LED Sequencer; Compare finds the traffic light's views equivalent;
//  - a share link of the Ten LED Chaser restores the same drawing.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4173/EIM-Schematic-Lite/';
const OUT = process.argv[3] ?? 'output/digital';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1.5 });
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
await page.waitForFunction(() => Object.keys(window.__schematic?.getState().officialLibrary ?? {}).length > 0, null, { timeout: 30000 });
await page.waitForTimeout(800);

// ── 1. Library ──
const DEVICES = [
  ['CD4017B', ['cd4017', 'cd4017_block', 'bb-cd4017']],
  ['CD4026B', ['cd4026', 'cd4026_block', 'bb-cd4026']],
  ['CD4013B', ['cd4013', 'cd4013_block', 'bb-cd4013']],
  ['CD4093B', ['cd4093', 'cd4093_block', 'bb-cd4093']],
  ['74HC595', ['hc595', 'hc595_block', 'bb-hc595']],
];
for (const [part, want] of DEVICES) {
  await page.fill('[data-testid=sidebar-search]', part);
  await page.waitForTimeout(300);
  const ids = await page.evaluate(() => [...document.querySelectorAll('[data-testid=search-results] [data-testid^="sym-"]')].map((e) => e.getAttribute('data-testid').slice(4)).filter((i) => !i.startsWith('menu-')));
  check(`searching "${part}" finds ${want.join(', ')}`, want.every((r) => ids.includes(r)), ids.slice(0, 8).join(' '));
}
await page.fill('[data-testid=sidebar-search]', 'seven segment');
await page.waitForTimeout(300);
const seg = await page.evaluate(() => [...document.querySelectorAll('[data-testid=search-results] [data-testid^="sym-"]')].map((e) => e.getAttribute('data-testid').slice(4)));
check('the seven-segment display is found (symbol and part)', seg.includes('seg7_cc') && seg.includes('bb-seg7-cc'), seg.slice(0, 6).join(' '));
await page.fill('[data-testid=sidebar-search]', '');
await page.waitForTimeout(300);
const cat = page.locator('[data-testid="cat-Digital ICs"]');
check('the Standard Library has a Digital ICs category', (await cat.count()) === 1);
if (await cat.count()) {
  const tiles = await cat.evaluate((el) => [...el.querySelectorAll('[data-testid^="sym-"]')].map((e) => e.getAttribute('data-testid').slice(4)).filter((i) => !i.startsWith('menu-')));
  const want = DEVICES.flatMap(([, r]) => r.slice(0, 2));
  check('Digital ICs lists exactly each symbol and block once', tiles.length === want.length && want.every((w) => tiles.filter((t) => t === w).length === 1), tiles.join(' '));
  await cat.scrollIntoViewIfNeeded();
  await page.locator('[data-testid=sidebar]').screenshot({ path: path.join(OUT, '00-library.png') });
}

// ── 2. Examples dialog ──
const IDS = [
  'three-led-sequencer', 'ten-led-chaser', 'traffic-light-controller', 'push-button-digital-counter', 'automatic-digital-counter',
  'push-button-toggle', 'clock-frequency-divider', 'schmitt-trigger-oscillator', 'shift-register-8-led', 'led-memory-register',
];
const state = () => page.evaluate(() => { const s = window.__schematic.getState(); return { doc: s.doc, past: s.past.length }; });
async function openDialog() {
  await page.click('[data-testid=more-menu]');
  await page.click('[data-testid=more-examples]');
  await page.waitForSelector('[data-testid=examples-dialog]');
}
const row = (id) => `[data-testid=example][data-id="${id}"]`;
await openDialog();
await page.selectOption('[data-testid=examples-category]', 'Digital Circuits & Logic');
const listed = await page.evaluate(() => [...document.querySelectorAll('[data-testid=example]')].map((r) => r.getAttribute('data-id')));
check('Digital Circuits & Logic lists the ten examples', JSON.stringify(listed) === JSON.stringify(IDS), listed.join(', '));
const both = await page.evaluate((ids) => ids.every((id) => { const r = document.querySelector(`[data-testid=example][data-id="${id}"]`); return r && !r.querySelector('[data-testid=example-limitation]') && r.querySelector('[data-testid=example-breadboard]')?.checked && r.querySelector('[data-testid=example-schematic]')?.checked; }), IDS);
check('every digital example has both views and no limitation', both);
await page.screenshot({ path: path.join(OUT, '01-dialog.png') });
await page.keyboard.press('Escape');
await page.waitForTimeout(300);

async function openExample(id, v = { schematic: true, breadboard: true, explanation: true }) {
  await page.evaluate(() => window.__schematic.getState().markSaved());
  await openDialog();
  for (const [k, on] of Object.entries(v)) {
    const box = page.locator(`${row(id)} [data-testid=example-${k}]`);
    if ((await box.isChecked()) !== on) await box.click();
  }
  await page.click(`${row(id)} [data-testid=example-open]`);
  await page.waitForSelector('[data-testid=examples-dialog]', { state: 'detached' });
  await page.waitForTimeout(800);
}
const running = () => page.evaluate(() => !!document.querySelector('[data-testid=sim-panel], [data-testid=wave-viewer]'));
async function run(tran) {
  if (!(await running())) await page.click('[data-testid=sim-run]');
  if (tran) await page.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: 120000 });
  else await page.waitForSelector('[data-testid=sim-panel]', { timeout: 30000 });
  await page.waitForTimeout(800);
}
async function stop() {
  if (await running()) await page.click('[data-testid=sim-run]');
  await page.waitForTimeout(300);
}
const tags = () => page.evaluate(() => {
  const probes = window.__schematic.getState().doc.probes ?? [];
  return [...document.querySelectorAll('[data-testid=probe-tag]')].map((e) => [probes.find((p) => p.id === e.getAttribute('data-probe'))?.label ?? '', e.getAttribute('data-value') ?? '']);
});
const diagnostics = () => page.evaluate(() => [...document.querySelectorAll('[data-testid=sim-diagnostic]')].map((e) => `${e.getAttribute('data-severity') ?? ''}:${e.textContent}`));

// Expected DC readings: worked out independently in digitalExamples.test.ts (LED current from the
// CD4000 / HC output tables and the LED model, 7-segment decoding of 0).
const DC = {
  'push-button-digital-counter': { 'I(a)': '5.765 mA', 'I(b)': '5.765 mA', 'I(g)': '0 A' },
  'push-button-toggle': { 'V(CLK)': '0 V', 'V(Q̄)': '9.000 V', 'I(LED)': '0 A' },
  'shift-register-8-led': { 'V(DATA)': '5.000 V', 'I(QA)': '0 A', 'I(QH)': '0 A' },
  'led-memory-register': { 'V(DATA)': '5.000 V', 'I(QA)': '0 A', 'I(QH)': '0 A' },
};
for (const id of IDS) {
  await openExample(id);
  const d = (await state()).doc;
  const s = d.components.filter((c) => c.id.startsWith('s:')).length;
  const b = d.components.filter((c) => c.id.startsWith('bb:')).length;
  check(`${id}: both views open`, s > 0 && b > 0, `${s} + ${b} parts`);
  await page.locator('main').screenshot({ path: path.join(OUT, `design-${id}.png`) });
  const tran = !DC[id];
  await run(tran);
  if (tran) {
    const st = await page.locator('[data-testid=wave-status]').textContent();
    check(`${id}: transient finishes without errors`, !/fail|error/i.test(st ?? ''), st?.trim());
  } else {
    // With both drawings open only the schematic's probes are kept (exampleViews.ts); the build's
    // own probes are read with the breadboard opened alone (below).
    const t = await tags();
    for (const [label, want] of Object.entries(DC[id])) {
      const got = t.filter(([l]) => l === label).map(([, v]) => v);
      check(`${id}: schematic ${label} = ${want}`, got.length === 1 && got[0] === want, got.join(' / '));
    }
  }
  const bad = (await diagnostics()).filter((x) => /^(error|warning)/.test(x));
  check(`${id}: no errors or warnings`, bad.length === 0, bad.slice(0, 2).join(' | '));
  await page.locator('main').screenshot({ path: path.join(OUT, `pair-${id}.png`) });
  await stop();
  if (!tran) {
    await openExample(id, { schematic: false, breadboard: true, explanation: false });
    await run(false);
    const t = await tags();
    for (const [label, want] of Object.entries(DC[id])) {
      const got = t.filter(([l]) => l === label).map(([, v]) => v);
      check(`${id}: breadboard ${label} = ${want}`, got.length === 1 && got[0] === want, got.join(' / '));
    }
    await stop();
  }
}

// ── 3. Toggle: real button presses (schematic view only) ──
await openExample('push-button-toggle', { schematic: true, breadboard: false, explanation: false });
await run(false);
const scr = (x, y) => page.evaluate(([x, y]) => {
  const v = window.__schematic.getState().view;
  const r = document.querySelector('[data-testid=canvas]').getBoundingClientRect();
  return { x: r.left + x * v.zoom + v.offsetX, y: r.top + y * v.zoom + v.offsetY };
}, [x, y]);
const led = async () => (await tags()).find(([l]) => l.startsWith('I(LED)'))?.[1];
const s1 = (await state()).doc.components.find((c) => c.ref === 'S1');
const p = await scr(s1.x, s1.y - 3);
const before = await state();
const presses = [];
for (let k = 0; k < 2; k++) {
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.waitForTimeout(400);
  await page.mouse.up();
  await page.waitForTimeout(500);
  presses.push(await led());
  if (k === 0) await page.screenshot({ path: path.join(OUT, '02-toggle-on.png') });
}
check('first press: the LED turns on (5.79 mA, worked out from the CD4013B output and LED model)', presses[0] === '5.793 mA', presses[0]);
check('second press: the LED turns off', presses[1] === '0 A', presses[1]);
const after = await state();
check('presses are runtime only (no document edit, no history step)', after.past === before.past && JSON.stringify(after.doc) === JSON.stringify(before.doc));
await stop();

// ── 4. Playback (Three LED Sequencer) ──
await openExample('three-led-sequencer', { schematic: true, breadboard: false, explanation: false });
await run(true);
check('playback is available for the finished run', (await page.getAttribute('[data-testid=playback-bar]', 'data-disabled')) === 'false');
await page.click('[data-testid=playback-play]');
await page.waitForTimeout(1500);
const mode = await page.getAttribute('[data-testid=playback-bar]', 'data-mode');
const t = Number(await page.getAttribute('[data-testid=playback-time]', 'data-t'));
check('playback plays (time advances)', mode === 'playing' && t > 0, `${mode} t=${t}`);
const glow = await page.locator('[data-testid=led-glow]').count();
check('an LED glows during playback', glow >= 1, `${glow}`);
await page.screenshot({ path: path.join(OUT, '03-playback.png') });
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
check('Esc stops playback', (await page.getAttribute('[data-testid=playback-bar]', 'data-mode')) === 'idle');
await stop();

// ── 5. Compare (Traffic Light, both views) ──
await openExample('traffic-light-controller', { schematic: true, breadboard: true, explanation: false });
await page.click('[data-testid=more-menu]');
await page.click('[data-testid=more-compare]');
await page.waitForSelector('[data-testid=compare-panel]');
await page.waitForTimeout(800);
const cmp = await page.evaluate(() => ({
  ok: document.querySelector('[data-testid=compare-summary]')?.getAttribute('data-ok'),
  summary: document.querySelector('[data-testid=compare-summary]')?.textContent ?? '',
  findings: [...document.querySelectorAll('[data-testid=compare-finding]')].map((f) => `${f.getAttribute('data-severity')}:${f.textContent}`),
}));
check('Compare: the traffic light schematic and build are equivalent', cmp.ok === 'true' && !cmp.findings.some((f) => /^error/.test(f)), `${cmp.summary} ${cmp.findings.slice(0, 2).join(' | ')}`);
await page.screenshot({ path: path.join(OUT, '04-compare.png') });
await page.click('[data-testid=more-menu]');
await page.click('[data-testid=more-compare]');
await page.waitForTimeout(300);

// ── 6. Share link round trip (Ten LED Chaser) ──
await openExample('ten-led-chaser', { schematic: true, breadboard: true, explanation: false });
const original = (await state()).doc;
await page.click('[data-testid=share]');
await page.waitForSelector('[data-testid=share-dialog]');
await page.waitForFunction(() => document.querySelector('[data-testid=share-url]')?.value.includes('#share=s1.'), null, { timeout: 10000 });
const url = await page.inputValue('[data-testid=share-url]');
await page.keyboard.press('Escape');
const p2 = await ctx.newPage();
p2.on('pageerror', (e) => errors.push(String(e)));
await p2.goto(url);
await p2.waitForFunction(() => (window.__schematic?.getState().doc.components.length ?? 0) > 0, null, { timeout: 30000 });
await p2.waitForTimeout(800);
const shared = await p2.evaluate(() => window.__schematic.getState().doc);
const key = (d) => JSON.stringify({ c: d.components.map((c) => [c.id, c.symbolId, c.x, c.y, c.rotation, c.value, c.config ?? null]), w: d.wires.length, p: (d.probes ?? []).length });
check('the share link restores the same drawing', key(shared) === key(original), `${shared.components.length} parts, ${shared.wires.length} wires`);
await p2.close();

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
