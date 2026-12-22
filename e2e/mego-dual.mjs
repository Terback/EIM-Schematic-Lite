// MEGO Dual, TL072 dual-supply examples, physical inductors and Zoolark's one ground lead
// (V2, Microsoft Edge via playwright-core). Local checks only.
// usage: node mego-dual.mjs <baseUrl> <outputDir> [beforeDir]
//  - library search: the dual-supply aliases find MEGO Dual; both inductors are listed;
//  - MEGO Dual in a DC circuit: ±12 V readings, steppers / fields (undoable), per-channel On / Off
//    (the off half of the display goes dark), an out-of-range value refused;
//  - TL072 inverting / non-inverting examples (schematic + breadboard): transient run, readings,
//    Zoolark screens with data, Compare (connectivity + simulation match), playback locks the
//    MEGO Dual controls;
//  - axial / radial inductors on a breadboard, upright and rotated (screenshot);
//  - Share link and embed of the TL072 example open with MEGO Dual;
//  - optional `beforeDir`: screenshots of the Zoolark examples before / after the single ground lead.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const BASE = process.argv[2] ?? 'http://localhost:4173/EIM-Schematic-Lite/';
const OUT = path.resolve(process.argv[3] ?? 'output/mego-dual');
const BEFORE = process.argv[4] ? path.resolve(process.argv[4]) : null;
// Optional: the TL072 breadboard files from before MEGO Dual was seated (before / after screenshots).
const BEFORE_MOUNT = process.argv[5] ? path.resolve(process.argv[5]) : null;
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1.5, permissions: ['clipboard-read', 'clipboard-write'] });
await ctx.addInitScript(() => {
  delete window.showOpenFilePicker;
  delete window.showSaveFilePicker;
});
const page = await ctx.newPage();
const errors = [];
page.on('dialog', (d) => d.accept());
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};
const ready = (p) => p.waitForFunction(() => Object.keys(window.__schematic?.getState().officialLibrary ?? {}).length > 0, null, { timeout: 30000 });

await page.goto(BASE);
await ready(page);
await page.waitForTimeout(800);

const fit = async () => {
  await page.keyboard.press('Escape');
  await page.locator('button[title^="Fit to view"]').first().click();
  await page.waitForTimeout(500);
};
const runSim = async (tran) => {
  await page.click('[data-testid=sim-run]');
  if (tran) await page.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: 90000 });
  else await page.waitForSelector('[data-testid=sim-panel]', { timeout: 30000 });
  await page.waitForTimeout(800);
};
const stopSim = async () => {
  if (await page.evaluate(() => !!document.querySelector('[data-testid=sim-panel], [data-testid=wave-viewer]'))) await page.click('[data-testid=sim-run]');
  await page.waitForTimeout(300);
};
const diags = (sev) => page.evaluate((s) => [...document.querySelectorAll('[data-testid=sim-diagnostic]')].filter((d) => !s || d.getAttribute('data-severity') === s).map((d) => `${d.getAttribute('data-code')}: ${d.textContent}`), sev);
const dualCfg = (id) => page.evaluate((cid) => window.__schematic.getState().doc.components.find((c) => c.id === cid)?.config ?? null, id);
const openExample = async (id) => {
  await page.evaluate(() => window.__schematic.getState().markSaved());
  await page.click('[data-testid=more-menu]');
  await page.click('[data-testid=more-examples]');
  await page.waitForSelector('[data-testid=examples-dialog]');
  await page.click(`[data-testid=example][data-id="${id}"] [data-testid=example-open]`);
  await page.waitForSelector('[data-testid=examples-dialog]', { state: 'detached' });
  await page.waitForTimeout(900);
};

// ── 1. Library search ──
for (const q of ['Split supply', 'Bipolar power supply', 'Dual DC supply', 'Positive and negative supply']) {
  await page.fill('[data-testid=sidebar-search]', q);
  await page.waitForTimeout(300);
  const ids = await page.evaluate(() => [...document.querySelectorAll('[data-testid=search-results] [data-testid^="sym-"]')].map((e) => e.getAttribute('data-testid').slice(4)));
  check(`search "${q}" finds MEGO Dual`, ids.includes('eim-mego-dual'), ids.slice(0, 5).join(' '));
}
await page.fill('[data-testid=sidebar-search]', 'inductor');
await page.waitForTimeout(300);
{
  const ids = await page.evaluate(() => [...document.querySelectorAll('[data-testid=search-results] [data-testid^="sym-"]')].map((e) => e.getAttribute('data-testid').slice(4)));
  check('search "inductor" finds the schematic, axial and radial inductors', ['inductor', 'bb-inductor-axial', 'bb-inductor-radial'].every((i) => ids.includes(i)), ids.join(' '));
}
await page.fill('[data-testid=sidebar-search]', '');

// ── 2. MEGO Dual in a DC circuit ──
await page.evaluate(() => {
  const s = window.__schematic.getState();
  s.loadDocument({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} });
  const sym = s.placeSym('eim-mego-dual');
  const r = (id, x, y, rot) => ({ id, symbolId: 'resistor_us', name: 'Resistor', ref: id, value: id === 'R1' ? '1k' : '2k', x, y, rotation: rot, mirror: false, showRef: true, showValue: true });
  const comps = [
    { id: 'U1', symbolId: sym.id, name: sym.name, ref: 'U1', value: 'MEGO Dual', x: 300, y: 200, rotation: 0, mirror: false, showRef: true, showValue: true, config: { positiveVoltage: 12, negativeVoltage: -12 } },
    r('R1', 200, 340, 90), r('R2', 390, 340, 90),
    { id: 'G1', symbolId: 'gnd', name: 'GND', ref: '#PWR1', value: 'GND', x: 300, y: 420, rotation: 0, mirror: false, showRef: false, showValue: false },
  ];
  // Pins: +VCC (200, 260), GND Left (210, 260), GND Right (380, 260), −VCC (390, 260).
  const w = (id, a, b) => ({ id, a, b });
  const wires = [
    w('w1', { x: 200, y: 260 }, { x: 200, y: 310 }),
    w('w2', { x: 390, y: 260 }, { x: 390, y: 310 }),
    w('w3', { x: 200, y: 370 }, { x: 200, y: 400 }), w('w4', { x: 200, y: 400 }, { x: 390, y: 400 }), w('w5', { x: 390, y: 370 }, { x: 390, y: 400 }),
    w('w6', { x: 300, y: 400 }, { x: 300, y: 420 }),
    w('w7', { x: 210, y: 260 }, { x: 210, y: 290 }), w('w8', { x: 210, y: 290 }, { x: 300, y: 290 }), w('w9', { x: 300, y: 290 }, { x: 300, y: 400 }),
  ];
  s.commit({ ...window.__schematic.getState().doc, components: comps, wires, probes: [{ id: 'p1', kind: 'voltage', component: 'R1', pin: '2', label: 'V+' }, { id: 'p2', kind: 'voltage', component: 'R2', pin: '2', label: 'V−' }] });
});
await fit();
await runSim(false);
{
  const rows = await page.locator('[data-testid=inst-control][data-model="mego-dual"]').count();
  const pos = await page.textContent('[data-testid=dual-value-pos]');
  const neg = await page.textContent('[data-testid=dual-value-neg]');
  check('panel: one MEGO Dual row with both outputs', rows === 1);
  check('+VCC reads 12.0 V and 12.0 mA (1 kΩ load)', /12\.0 V · 12\.0 mA/.test(pos ?? ''), pos);
  check('−VCC reads −12.0 V and 6.00 mA (2 kΩ load)', /-12\.0 V · 6\.00 mA/.test(neg ?? ''), neg);
  check('no simulation errors', (await diags('error')).length === 0, (await diags('error')).join(' | '));
  check('the ideal-output note is shown (no documented current limit)', (await diags('info')).some((d) => /no current or power limit/.test(d)));
  await page.screenshot({ path: path.join(OUT, '01-mego-dual-dc.png') });
  await page.click('[data-testid=dual-down-pos]');
  await page.waitForTimeout(500);
  check('+ stepper: 12 → 11.9 V (document setting)', (await dualCfg('U1'))?.positiveVoltage === 11.9);
  check('… the reading follows', /11\.9 V/.test((await page.textContent('[data-testid=dual-value-pos]')) ?? ''));
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(500);
  check('undo restores 12 V', (await dualCfg('U1'))?.positiveVoltage === 12);
  await page.fill('[data-testid=dual-voltage-neg]', '-5');
  await page.press('[data-testid=dual-voltage-neg]', 'Enter');
  await page.waitForTimeout(500);
  check('− field: −5 V applied', (await dualCfg('U1'))?.negativeVoltage === -5 && /-5\.00 V/.test((await page.textContent('[data-testid=dual-value-neg]')) ?? ''));
  await page.fill('[data-testid=dual-voltage-neg]', '-13');
  await page.press('[data-testid=dual-voltage-neg]', 'Enter');
  await page.waitForTimeout(400);
  check('− field: −13 V refused with a message (not clamped)', (await dualCfg('U1'))?.negativeVoltage === -5 && (await page.locator('[data-testid=inst-error]').count()) > 0, await page.locator('[data-testid=inst-error]').first().textContent().catch(() => ''));
  const shown = () => page.evaluate(() => [...document.querySelectorAll('[data-id="U1"] text')].map((t) => t.textContent).join('|'));
  const before = await shown();
  await page.click('[data-testid=dual-power-neg]');
  await page.waitForTimeout(500);
  const after = await shown();
  check('− channel Off: the panel says Off', (await page.textContent('[data-testid=dual-value-neg]'))?.trim() === 'Off');
  check('… the negative half of the display goes dark, the positive half stays', /12\.0/.test(after) && !/5\.0/.test(after) && /5\.0/.test(before), `${before} → ${after}`);
  const tagsNow = await page.evaluate(() => [...document.querySelectorAll('[data-testid=probe-tag]')].map((t) => `${t.getAttribute('data-label') ?? t.textContent}=${t.getAttribute('data-value')}`));
  check('… V− reads 0 V, V+ still 12 V', tagsNow.some((t) => /V−.*=0(\.0+)? ?[mµ]?V$/.test(t)) && tagsNow.some((t) => /V\+.*=12\.00 V$/.test(t)), tagsNow.join(' '));
  await page.screenshot({ path: path.join(OUT, '02-mego-dual-negative-off.png') });
  await page.click('[data-testid=dual-power-neg]');
  await stopSim();
}

// ── 3. TL072 examples ──
for (const [id, file, want] of [
  ['op-amp-inverting-amplifier', '03-tl072-inverting', { pp: 4.7, sign: -1 }],
  ['op-amp-non-inverting-amplifier', '05-tl072-non-inverting', { pp: 5.7, sign: 1 }],
]) {
  await openExample(id);
  const views = await page.evaluate(() => {
    const d = window.__schematic.getState().doc;
    const of = (p) => d.components.filter((c) => c.id.startsWith(p)).map((c) => c.symbolId);
    const has = (ids, want) => want.every((w) => ids.filter((x) => x === w).length >= (w === 'resistor_us' || w === 'bb-resistor' ? 2 : 1));
    // V2.1.2: the parts of each view, not a count (ground may be drawn with labels).
    return { s: has(of('s:'), ['eim-mego-dual', 'tl072_a', 'eim-zoolark', 'resistor_us']), b: has(of('bb:'), ['eim-mego-dual', 'bb-tl072', 'eim-zoolark', 'bb-resistor', 'bb-half-400']), dual: d.components.filter((c) => c.symbolId.startsWith('eim-mego-dual')).length, tl: d.components.filter((c) => c.symbolId === 'bb-tl072').length };
  });
  check(`${id}: schematic and breadboard views with MEGO Dual and the TL072 DIP-8`, views.s && views.b && views.dual === 2 && views.tl === 1, JSON.stringify(views));
  await fit();
  await page.screenshot({ path: path.join(OUT, `${file}-design.png`) });
  await runSim(true);
  const errs = await diags('error');
  check(`${id}: transient run without errors`, errs.length === 0, errs.join(' | '));
  const dual = await page.evaluate(() => [...document.querySelectorAll('[data-testid=inst-control][data-model="mego-dual"]')].map((r) => r.textContent));
  check(`${id}: both MEGO Dual rows show +12 V / −12 V`, dual.length === 2 && dual.every((t) => /12\.0 V/.test(t) && /-12\.0 V/.test(t)), dual.join(' / '));
  const svg = await page.evaluate(() => document.querySelector('[data-testid=canvas]')?.innerHTML ?? '');
  check(`${id}: Zoolark screens show simulated data (no NO DATA)`, !/NO DATA/.test(svg));
  await page.screenshot({ path: path.join(OUT, `${file}-run.png`) });
  // Playback locks MEGO Dual's controls.
  await page.click('[data-testid=playback-play]');
  await page.waitForTimeout(600);
  const ids = await page.evaluate(() => window.__schematic.getState().doc.components.filter((c) => c.symbolId.startsWith('eim-mego-dual')).map((c) => c.id));
  const locked = await page.locator('[data-testid=dual-down-pos]').first().isDisabled().catch(() => true);
  await page.locator('[data-testid=dual-down-pos]').first().click({ force: true, timeout: 2000 }).catch(() => {});
  await page.waitForTimeout(300);
  check(`${id}: playback locks the MEGO Dual controls`, locked && (await dualCfg(ids[0]))?.positiveVoltage === 12);
  await page.screenshot({ path: path.join(OUT, `${file}-playback.png`) });
  await page.click('[data-testid=playback-stop]');
  await page.waitForTimeout(300);
  await stopSim();
  // Compare: connectivity and simulation.
  if (!(await page.locator('[data-testid=compare-panel]').isVisible())) {
    await page.click('[data-testid=more-menu]');
    await page.click('[data-testid=more-compare]');
  }
  await page.waitForSelector('[data-testid=compare-panel]');
  await page.waitForTimeout(600);
  const sum = await page.evaluate(() => ({ ok: document.querySelector('[data-testid=compare-summary]')?.getAttribute('data-ok'), text: document.querySelector('[data-testid=compare-summary]')?.textContent, errors: [...document.querySelectorAll('[data-testid=compare-finding]')].filter((f) => f.getAttribute('data-severity') !== 'info').map((f) => f.textContent) }));
  check(`${id}: Compare finds the two views equivalent`, sum.ok === 'true' && sum.errors.length === 0, `${sum.text} ${sum.errors.join(' | ')}`);
  await page.click('[data-testid=compare-sim-run]');
  await page.waitForSelector('[data-testid=compare-sim-result]', { timeout: 120000 });
  const simStatus = await page.getAttribute('[data-testid=compare-sim-result]', 'data-status');
  check(`${id}: Compare simulation: match`, simStatus === 'match', (await page.textContent('[data-testid=compare-sim-summary]')) ?? '');
  await page.screenshot({ path: path.join(OUT, `${file}-compare.png`) });
  await page.click('[data-testid=more-menu]');
  await page.click('[data-testid=more-compare]');
  await page.waitForTimeout(300);
  check(`${id}: Compare panel closes again`, !(await page.locator('[data-testid=compare-panel]').isVisible()));
  await page.waitForTimeout(200);
  void want;
}

// ── 4. Physical inductors on a breadboard ──
await page.evaluate(() => {
  const s = window.__schematic.getState();
  s.loadDocument({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} });
  const bb = s.placeSym('bb-half-400');
  const c = (id, sym, value, x, y, rotation = 0, extra = {}) => ({ id, symbolId: sym, name: id, ref: id, value, x, y, rotation, mirror: false, showRef: true, showValue: true, ...extra });
  // Board at (600, 260): column c at x = 600 + (c − 15) × 10; rows A … E at y 280 … 320, J … F at 210 … 250.
  const comps = [
    c('BB1', bb.id, '', 600, 260),
    c('L1', 'bb-inductor-axial', '100µH', 520, 290),
    c('L2', 'bb-inductor-radial', '1mH', 640, 290),
    c('L3', 'bb-inductor-axial', '10mH', 580, 230, 90),
    c('L4', 'bb-inductor-radial', '470µH', 700, 230, 90),
  ];
  s.commit({ ...window.__schematic.getState().doc, components: comps });
});
await fit();
await page.screenshot({ path: path.join(OUT, '07-inductors-breadboard.png') });
check('inductors render on the board without missing-symbol placeholders', await page.evaluate(() => !/missing symbol|unknown symbol/i.test(document.querySelector('[data-testid=canvas]')?.innerHTML ?? '')));

// ── 5. Share and embed of the TL072 example ──
await openExample('op-amp-inverting-amplifier');
await page.click('[data-testid=share]');
await page.waitForSelector('[data-testid=share-dialog]');
await page.waitForFunction(() => document.querySelector('[data-testid=share-url]')?.value.includes('#share=s1.'), null, { timeout: 10000 });
const link = await page.inputValue('[data-testid=share-url]');
await page.click('[data-testid=share-tab-embed]');
await page.click('[data-testid=embed-mode-viewer]');
await page.waitForTimeout(400);
const embedHtml = await page.inputValue('[data-testid=embed-html]');
await page.keyboard.press('Escape');
{
  const ctxB = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  const b = await ctxB.newPage();
  await b.goto(link);
  await ready(b);
  await b.waitForTimeout(1200);
  const got = await b.evaluate(() => window.__schematic.getState().doc.components.filter((c) => c.symbolId.startsWith('eim-mego-dual')).map((c) => c.config));
  check('share link: the copy opens with both MEGO Duals at ±12 V', got.length === 2 && got.every((c) => c?.positiveVoltage === 12 && c?.negativeVoltage === -12), JSON.stringify(got));
  const src = /src="([^"]+)"/.exec(embedHtml)?.[1]?.replace(/&amp;/g, '&');
  if (src) {
    await b.goto(src);
    await b.waitForTimeout(2500);
    const n = await b.evaluate(() => window.__schematic?.getState().doc.components.filter((c) => c.symbolId.startsWith('eim-mego-dual')).length ?? 0);
    check('embed (viewer): the TL072 example with MEGO Dual is shown', n === 2);
    await b.screenshot({ path: path.join(OUT, '08-embed-tl072.png') });
  } else check('embed snippet has an address', false, embedHtml.slice(0, 80));
  await ctxB.close();
}

// ── 6. Zoolark: one ground lead (before / after) ──
for (const f of ['33-zoolark-low-pass-breadboard', '40-lm358-inverting-amplifier-schematic']) {
  const after = path.join(ROOT, 'examples', 'v2', `${f}.schematic.json`);
  await page.evaluate(() => window.__schematic.getState().markSaved());
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+o')]);
  await fc.setFiles(after);
  await page.waitForTimeout(900);
  await fit();
  await page.screenshot({ path: path.join(OUT, `09-zoolark-ground-after-${f}.png`) });
  if (BEFORE && fs.existsSync(path.join(BEFORE, `${f}.schematic.json`))) {
    await page.evaluate(() => window.__schematic.getState().markSaved());
    const [fc2] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+o')]);
    await fc2.setFiles(path.join(BEFORE, `${f}.schematic.json`));
    await page.waitForTimeout(900);
    await fit();
    await page.screenshot({ path: path.join(OUT, `09-zoolark-ground-before-${f}.png`) });
  }
}

// ── 7. MEGO Dual seated directly on the breadboard power rails ──
const openFile = async (file) => {
  await page.evaluate(() => window.__schematic.getState().markSaved());
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+o')]);
  await fc.setFiles(file);
  await page.waitForTimeout(900);
  await fit();
};
const scr = async (x, y) => {
  const box = await page.locator('[data-testid=canvas]').boundingBox();
  const v = await page.evaluate(() => window.__schematic.getState().view);
  return { x: box.x + x * v.zoom + v.offsetX, y: box.y + y * v.zoom + v.offsetY };
};
const u2 = () => page.evaluate(() => window.__schematic.getState().doc.components.find((c) => c.ref === 'U2'));
const drag = async (from, to) => {
  const a = await scr(from.x, from.y);
  const b = await scr(to.x, to.y);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 14 });
  await page.mouse.up();
  await page.waitForTimeout(400);
};
for (const [f, tag] of [['43-tl072-inverting-amplifier-breadboard', 'inverting'], ['44-tl072-non-inverting-amplifier-breadboard', 'non-inverting']]) {
  if (BEFORE_MOUNT && fs.existsSync(path.join(BEFORE_MOUNT, `${f}.schematic.json`))) {
    await openFile(path.join(BEFORE_MOUNT, `${f}.schematic.json`));
    await page.screenshot({ path: path.join(OUT, `10-mount-before-${tag}.png`) });
  }
  await openFile(path.join(ROOT, 'examples', 'v2', `${f}.schematic.json`));
  await page.screenshot({ path: path.join(OUT, `10-mount-after-${tag}.png`) });
  const home = await u2();
  const wiresOn = await page.evaluate(() => {
    const s = window.__schematic.getState();
    return s.doc.wires.filter((w) => s.doc.components.some((c) => c.ref === 'U2') && JSON.stringify(w).includes('U2')).length;
  });
  check(`${tag}: MEGO Dual is seated on the rails (TN30), no power wires`, home.mount?.hole === 'TN30' && home.rotation === 270 && wiresOn === 0, JSON.stringify(home.mount));
  await runSim(true);
  const errs = await diags('error');
  const row = await page.evaluate(() => [...document.querySelectorAll('[data-testid=inst-control][data-model="mego-dual"]')].map((r) => r.textContent).join(' / '));
  check(`${tag}: seated MEGO Dual powers the TL072 (+12 V / −12 V, no errors)`, errs.length === 0 && /12\.0 V/.test(row) && /-12\.0 V/.test(row) && !/NO DATA/.test(await page.evaluate(() => document.querySelector('[data-testid=canvas]')?.innerHTML ?? '')), `${row} ${errs.join(' | ')}`);
  await stopSim();
  if (tag !== 'inverting') continue;
  // Drag it off the board: it unmounts and its terminals leave the rails.
  await page.evaluate(() => window.__schematic.getState().setSelection([]));
  await drag({ x: home.x + 30, y: home.y }, { x: home.x + 30, y: home.y - 250 });
  const off = await u2();
  check('dragged off the board: MEGO Dual is no longer mounted', !off.mount && off.y === home.y - 250, JSON.stringify({ y: off.y, mount: off.mount }));
  await page.click('[data-testid=sim-run]');
  await page.waitForFunction(() => { const st = document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state'); return (st && st !== 'running') || document.querySelectorAll('[data-testid=sim-diagnostic]').length > 0; }, null, { timeout: 90000 });
  await page.waitForTimeout(800);
  const offState = await page.evaluate(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state'));
  const offDiag = `[${offState}] ` + (await diags()).join(' | ');
  const offRow = await page.evaluate(() => document.querySelector('[data-testid=inst-control][data-model="mego-dual"]')?.textContent ?? '');
  // The TL072's supply pins float without MEGO Dual: the run stops (no operating point) and MEGO Dual delivers nothing.
  check('… and the TL072 is no longer powered by it (run stops, no MEGO Dual current)', offState === 'failed' && /sim-tran-failed/.test(offDiag) && !/mA/.test(offRow), `${offRow} ${offDiag.slice(0, 200)}`);
  await page.screenshot({ path: path.join(OUT, '11-mount-dragged-off.png') });
  await stopSim();
  // Drag it back: it snaps onto the same holes and reseats.
  await fit();
  await page.evaluate(() => window.__schematic.getState().setSelection([]));
  await drag({ x: off.x + 30, y: off.y }, { x: home.x + 33, y: home.y + 3 });
  const back = await u2();
  check('dragged back: it snaps onto the rails and reseats (TN30)', back.x === home.x && back.y === home.y && back.mount?.hole === 'TN30', JSON.stringify({ x: back.x, y: back.y, mount: back.mount }));
  await runSim(true);
  const backRow = await page.evaluate(() => document.querySelector('[data-testid=inst-control][data-model="mego-dual"]')?.textContent ?? '');
  check('… readings back: +12 V / −12 V with supply current', /12\.0 V/.test(backRow) && /-12\.0 V/.test(backRow) && /mA/.test(backRow), backRow);
  await stopSim();
  // Rotate in place: the terminals leave the rail column, so it unmounts; undo reseats.
  await page.evaluate(() => window.__schematic.getState().setSelection(window.__schematic.getState().doc.components.filter((c) => c.ref === 'U2').map((c) => c.id)));
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.keyboard.press('r');
  await page.waitForTimeout(400);
  const rot = await u2();
  check('rotated (R): no longer on the rails, unmounted', rot.rotation !== 270 && !rot.mount, JSON.stringify({ r: rot.rotation, mount: rot.mount }));
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  const undone = await u2();
  check('undo: back on the rails, mounted', undone.rotation === 270 && undone.mount?.hole === 'TN30');
  await page.keyboard.press('Escape');
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ results, errors }, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
await browser.close();
process.exit(failed ? 1 : 0);
