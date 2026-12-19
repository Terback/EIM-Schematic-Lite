// LM358 dual op-amp (V2, Microsoft Edge via playwright-core).
// usage: node lm358.mjs <baseUrl> <outputDir>
//  - library search finds the schematic unit and the breadboard DIP-8;
//  - Properties switches a schematic unit between amplifier A and B (undoable);
//  - the four LM358 examples open with both views; the follower's DIP-8 is seated on the board;
//  - DC: both amplifiers give their readings at the same time, in the schematic and in the build;
//  - transient: the comparator's two amplifiers switch in opposite directions in one run;
//  - Compare: units A / B match the one package (connectivity and simulation); a missing VCC
//    jumper is reported once, naming pin 8 once.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4173/EIM-Schematic-Lite/';
const OUT = process.argv[3] ?? 'output/lm358';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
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

const state = () => page.evaluate(() => {
  const s = window.__schematic.getState();
  return { doc: s.doc };
});
const more = async (id) => {
  await page.click('[data-testid=more-menu]');
  await page.click(`[data-testid=${id}]`);
  await page.waitForTimeout(250);
};
const row = (id) => `[data-testid=example][data-id="${id}"]`;
async function openExample(id, v = { schematic: true, breadboard: true, explanation: true }) {
  await page.evaluate(() => window.__schematic.getState().markSaved());
  await more('more-examples');
  await page.waitForSelector('[data-testid=examples-dialog]');
  for (const [k, on] of Object.entries(v)) {
    const box = page.locator(`${row(id)} [data-testid=example-${k}]`);
    if ((await box.isEnabled()) && (await box.isChecked()) !== on) await box.click();
  }
  await page.click(`${row(id)} [data-testid=example-open]`);
  await page.waitForSelector('[data-testid=examples-dialog]', { state: 'detached' });
  await page.waitForTimeout(700);
}
async function runAndWait(tran) {
  await page.click('[data-testid=sim-run]');
  if (tran) await page.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: 90000 });
  else await page.waitForSelector('[data-testid=sim-panel]', { timeout: 30000 });
  await page.waitForTimeout(800);
}
async function stopSim() {
  if (await page.evaluate(() => !!document.querySelector('[data-testid=sim-panel], [data-testid=wave-viewer]'))) await page.click('[data-testid=sim-run]');
  await page.waitForTimeout(300);
}
// Probe tags by label (the tag text reads "Label = value").
const tags = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid=probe-tag]')].map((e) => [e.getAttribute('data-label') ?? (e.textContent ?? '').split(' = ')[0].trim(), e.getAttribute('data-value')])));
const diagnostics = () => page.evaluate(() => [...document.querySelectorAll('[data-testid=sim-diagnostic]')].map((d) => `${d.getAttribute('data-severity') ?? ''} ${d.textContent}`));
const volts = (t) => {
  const m = /^(-?[\d.]+) (m?)V$/.exec(t ?? '');
  return m ? Number(m[1]) * (m[2] === 'm' ? 1e-3 : 1) : NaN;
};
const comparePanel = () =>
  page.evaluate(() => {
    const p = document.querySelector('[data-testid=compare-panel]');
    if (!p) return null;
    return {
      ok: p.querySelector('[data-testid=compare-summary]')?.getAttribute('data-ok'),
      summary: p.querySelector('[data-testid=compare-summary]')?.textContent ?? '',
      findings: [...p.querySelectorAll('[data-testid=compare-finding]')].map((f) => ({ kind: f.getAttribute('data-kind'), severity: f.getAttribute('data-severity'), text: f.textContent })),
    };
  });
/** More → Compare (a second click if the panel was already open and the first one closed it). */
const openCompare = async () => {
  await more('more-compare');
  if (!(await page.locator('[data-testid=compare-panel]').count())) await more('more-compare');
  await page.waitForSelector('[data-testid=compare-panel]');
  await page.waitForTimeout(400);
};
const compareSim = async () => {
  await page.click('[data-testid=compare-sim-run]');
  await page.waitForSelector('[data-testid=compare-sim-result]', { timeout: 90000 });
  await page.waitForFunction(() => document.querySelector('[data-testid=compare-sim-result]')?.getAttribute('data-status') !== 'running', null, { timeout: 90000 });
  return page.evaluate(() => {
    const r = document.querySelector('[data-testid=compare-sim-result]');
    const rows = [...document.querySelectorAll('[data-testid=compare-sim-row]')];
    return { status: r.getAttribute('data-status'), summary: r.querySelector('[data-testid=compare-sim-summary]')?.textContent ?? '', rows: rows.length, bad: rows.filter((x) => x.getAttribute('data-ok') === 'false').length };
  });
};

// ── 1. Library ──
{
  await page.fill('[data-testid=sidebar-search]', 'LM358');
  await page.waitForTimeout(300);
  const ids = await page.evaluate(() => [...document.querySelectorAll('[data-testid=search-results] [data-testid^="sym-"]')].map((e) => e.getAttribute('data-testid').slice(4)));
  check('searching "LM358" finds the schematic unit and the breadboard DIP-8', ids.includes('lm358_a') && ids.includes('bb-lm358'), ids.slice(0, 6).join(' '));
  check('amplifier B is not listed separately (Properties switches it)', !ids.includes('lm358_b'));
  await page.fill('[data-testid=sidebar-search]', '');
}

// ── 2. Properties: amplifier A ↔ B ──
{
  await page.evaluate(() => {
    const s = window.__schematic.getState();
    s.loadDocument({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} });
    const sym = s.placeSym('lm358_a');
    const c = { id: 'u1', symbolId: sym.id, name: sym.name, ref: 'U1A', value: 'LM358', x: 400, y: 300, rotation: 0, mirror: false, showRef: true, showValue: true };
    s.commit({ ...s.doc, components: [c] });
    s.setDialog({ type: 'props', id: 'u1' });
  });
  await page.waitForSelector('[data-testid=props-lm358-unit]');
  const options = await page.locator('[data-testid=props-lm358-unit] option').allTextContents();
  check('Properties offers amplifier A and B', options.length === 2 && /A/.test(options[0]) && /B/.test(options[1]), options.join(' | '));
  await page.selectOption('[data-testid=props-lm358-unit]', 'B');
  await page.click('[data-testid=props-ok]');
  await page.waitForTimeout(300);
  const after = (await state()).doc.components[0];
  check('choosing B makes the part amplifier B (pins 5 / 6 / 7)', after.symbolId === 'lm358_b', after.symbolId);
  await page.screenshot({ path: path.join(OUT, '01-unit-b.png') });
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  check('undo returns to amplifier A', (await state()).doc.components[0]?.symbolId === 'lm358_a');
}

// ── 3. Voltage follower: both amplifiers in DC ──
await openExample('lm358-voltage-follower');
{
  const d = (await state()).doc;
  const pkg = d.components.find((c) => c.symbolId === 'bb-lm358');
  check('the build uses one LM358 DIP-8, seated on the breadboard', !!pkg && !!pkg.mount?.hole, JSON.stringify(pkg?.mount));
  check('the schematic draws units U1A and U1B', ['lm358_a', 'lm358_b'].every((sid) => d.components.some((c) => c.symbolId === sid)));
  await page.screenshot({ path: path.join(OUT, '02-follower.png') });
  await runAndWait(false);
  const t = await tags();
  check('schematic: amplifier A gives 4.500 V and amplifier B 3.600 V at the same time', t['Vout A'] === '4.500 V' && t['Vout B'] === '3.600 V', JSON.stringify(t));
  check('schematic: both load currents', t['I(RL1)'] === '4.500 mA' && t['I(RL2)'] === '3.600 mA');
  const diags = await diagnostics();
  check('no warnings or errors', !diags.some((x) => /^(error|warning)/.test(x)), diags.join(' | '));
  await page.screenshot({ path: path.join(OUT, '03-follower-dc.png') });
  await stopSim();
}
await openExample('lm358-voltage-follower', { schematic: false, breadboard: true, explanation: false });
{
  await runAndWait(false);
  const t = await tags();
  check('breadboard: the same readings from the DIP-8', t['Vout A'] === '4.500 V' && t['Vout B'] === '3.600 V' && t['I(RL2)'] === '3.600 mA', JSON.stringify(t));
  await page.screenshot({ path: path.join(OUT, '04-follower-breadboard.png') });
  await stopSim();
}

// ── 4. Compare: units A / B against the package ──
await openExample('lm358-voltage-follower');
await openCompare();
{
  const p = await comparePanel();
  check('Compare: the build matches the schematic (both units on one package)', p?.ok === 'true' && p.findings.filter((f) => f.severity !== 'info').length === 0, p?.summary);
  const sim = await compareSim();
  check('Compare simulations (DC): the same readings', sim.status === 'match' && sim.rows > 0 && sim.bad === 0, sim.summary);
  await page.screenshot({ path: path.join(OUT, '05-compare.png') });
  // Remove the jumper from VCC (pin 8, column 10) to the + rail.
  await page.evaluate(() => {
    const s = window.__schematic.getState();
    const u = s.doc.components.find((c) => c.symbolId === 'bb-lm358');
    const j = { x: u.x, y: u.y - 70 };
    s.commit({ ...s.doc, wires: s.doc.wires.filter((w) => !(w.style === 'jumper' && ((w.a.x === j.x && w.a.y === j.y) || (w.b.x === j.x && w.b.y === j.y)))) });
  });
  await page.waitForTimeout(600);
  const q = await comparePanel();
  const about8 = (q?.findings ?? []).filter((f) => /pin 8/.test(f.text));
  check('a missing VCC jumper: one finding for the shared supply pin', q?.ok === 'false' && about8.length === 1, q?.findings.map((f) => f.text).join(' | '));
  check('… naming pin 8 once', (about8[0]?.text.match(/U1 pin 8 \(VCC\)/g) ?? []).length === 1, about8[0]?.text);
  await page.screenshot({ path: path.join(OUT, '06-missing-vcc.png') });
}

// ── 5. Comparator: both amplifiers in one transient run ──
await openExample('lm358-voltage-comparator');
{
  await runAndWait(true);
  const status = await page.locator('[data-testid=wave-status]').textContent();
  check('comparator: the transient run completes', !/fail|error/i.test(status ?? ''), status?.trim());
  const t = await tags();
  const a = volts(t['Vout A']);
  const b = volts(t['Vout B']);
  // At the end (30 ms) the triangle is at 4 V, below the 4.5 V reference: A low, B high.
  check('comparator: A is low while B is high (opposite, simultaneously)', a < 0.1 && b > 7, `A ${t['Vout A']}, B ${t['Vout B']}`);
  const diags = await diagnostics();
  check('comparator: no warnings or errors', !diags.some((x) => /^(error|warning)/.test(x)), diags.join(' | '));
  await page.screenshot({ path: path.join(OUT, '07-comparator.png') });
  await stopSim();
  await openCompare();
  const p = await comparePanel();
  check('comparator: the build matches the schematic', p?.ok === 'true', p?.summary);
  const sim = await compareSim();
  check('comparator: Compare simulations (transient) match', sim.status === 'match' && sim.bad === 0, sim.summary);
  await page.screenshot({ path: path.join(OUT, '08-comparator-compare.png') });
}

// ── 6. Amplifiers ──
for (const id of ['lm358-inverting-amplifier', 'lm358-non-inverting-amplifier']) {
  await openExample(id);
  await runAndWait(true);
  const status = await page.locator('[data-testid=wave-status]').textContent();
  check(`${id}: the transient run completes`, !/fail|error/i.test(status ?? ''), status?.trim());
  const diags = await diagnostics();
  check(`${id}: no warnings or errors`, !diags.some((x) => /^(error|warning)/.test(x)), diags.join(' | '));
  await page.screenshot({ path: path.join(OUT, `09-${id}.png`) });
  await stopSim();
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
