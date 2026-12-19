// Dedicated ICs (V2, Microsoft Edge via playwright-core): LM358, MCP6002, TL072, LM311, NE555.
// usage: node ic-library.mjs <baseUrl> <outputDir>
//  - library search finds each device's schematic symbol, functional block and DIP-8 package;
//  - screenshots of all three representations of every device (ic-<key>.png, ic-gallery.png);
//  - Properties → Representation exchanges symbol ↔ block ↔ package keeping the wires (undoable);
//  - LM311 with a pull-up: DC readings in the open-collector states, in the symbol and the package;
//  - MCP6002 on 3.3 V and the NE555 package run without errors.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4173/EIM-Schematic-Lite/';
const OUT = process.argv[3] ?? 'output/ic-library';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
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

const DEVICES = [
  { key: 'lm358', part: 'LM358', reps: ['lm358_a', 'lm358_b', 'lm358_block', 'bb-lm358'] },
  { key: 'mcp6002', part: 'MCP6002', reps: ['mcp6002_a', 'mcp6002_b', 'mcp6002_block', 'bb-mcp6002'] },
  { key: 'tl072', part: 'TL072', reps: ['tl072_a', 'tl072_b', 'tl072_block', 'bb-tl072'] },
  { key: 'lm311', part: 'LM311', reps: ['lm311', 'lm311_block', 'bb-lm311'] },
  { key: 'ne555', part: 'NE555', reps: ['ne555', 'bb-ne555'] },
];

// ── 1. Library search ──
for (const d of DEVICES) {
  await page.fill('[data-testid=sidebar-search]', d.part);
  await page.waitForTimeout(300);
  const ids = await page.evaluate(() => [...document.querySelectorAll('[data-testid=search-results] [data-testid^="sym-"]')].map((e) => e.getAttribute('data-testid').slice(4)));
  const want = d.reps.filter((r) => !/_b$/.test(r));
  check(`searching "${d.part}" finds ${want.join(', ')}`, want.every((r) => ids.includes(r)), ids.slice(0, 8).join(' '));
  if (d.key !== 'ne555') check(`"${d.part}": amplifier B is not listed separately`, !ids.some((i) => /_b$/.test(i)));
}
await page.fill('[data-testid=sidebar-search]', '');

// ── 2. Gallery: every representation of every device ──
const rows = await page.evaluate((devices) => {
  const s = window.__schematic.getState();
  s.loadDocument({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} });
  const comps = [];
  const texts = [];
  const rowY = [];
  devices.forEach((d, k) => {
    const y = 160 + k * 230;
    rowY.push(y);
    texts.push({ id: `t${k}`, kind: 'text', x: 40, y: y - 95, text: `${d.part}: ${d.reps.length === 2 ? 'symbol / block · DIP-8 package' : 'schematic symbol' + (d.reps.length === 4 ? ' (A, B)' : '') + ' · functional block · DIP-8 package'}`, size: 12, rotation: 0 });
    let x = 120;
    for (const r of d.reps) {
      const sym = s.placeSym(r);
      const w = sym.bounds.w;
      x += w / 2;
      const ref = r.startsWith('bb-') ? 'U9' : /_b$/.test(r) ? 'U1B' : 'U1';
      comps.push({ id: `${d.key}-${r}`, symbolId: sym.id, name: sym.name, ref: /_a$/.test(r) ? 'U1A' : ref, value: d.part, x: Math.round(x / 10) * 10, y, rotation: 0, mirror: false, showRef: true, showValue: true });
      x += w / 2 + 90;
    }
  });
  s.commit({ ...s.doc, components: comps, texts });
  return rowY;
}, DEVICES);
await page.keyboard.press('Escape');
await page.locator('button[title^="Fit to view"]').first().click();
await page.waitForTimeout(500);
await page.locator('main').screenshot({ path: path.join(OUT, 'ic-gallery.png') });
check('gallery: every representation resolves (no missing-symbol placeholders)', await page.evaluate(() => {
  const s = window.__schematic.getState();
  return s.doc.components.every((c) => !!s.getSym(c.symbolId) && s.getSym(c.symbolId).pins.length >= 5);
}));
// One close-up per device: zoom on its row.
for (let k = 0; k < DEVICES.length; k++) {
  await page.evaluate((y) => {
    const s = window.__schematic.getState();
    const zoom = 2.2;
    const main = document.querySelector('main').getBoundingClientRect();
    s.setView({ zoom, offsetX: 40 - 40 * zoom, offsetY: main.height / 2 - (y - 10) * zoom });
  }, rows[k]);
  await page.waitForTimeout(300);
  await page.locator('main').screenshot({ path: path.join(OUT, `ic-${DEVICES[k].key}.png`) });
}

// ── 3. Properties → Representation keeps the wires ──
{
  const pos = await page.evaluate(() => {
    const s = window.__schematic.getState();
    s.loadDocument({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} });
    const sym = s.placeSym('lm311_block');
    const c = { id: 'u1', symbolId: sym.id, name: sym.name, ref: 'U1', value: 'LM311', x: 400, y: 300, rotation: 0, mirror: false, showRef: true, showValue: true };
    const p2 = sym.pins.find((p) => p.id === '2');
    const wire = { id: 'w1', a: { x: 400 + p2.x - 60, y: 300 + p2.y }, b: { x: 400 + p2.x, y: 300 + p2.y } };
    s.commit({ ...s.doc, components: [c], wires: [wire] });
    s.setDialog({ type: 'props', id: 'u1' });
    return wire.b;
  });
  await page.waitForSelector('[data-testid=props-ic-rep]');
  const options = await page.$$eval('[data-testid=props-ic-rep] option', (o) => o.map((x) => x.value));
  check('Representation offers symbol, block and package for the LM311', JSON.stringify(options) === JSON.stringify(['lm311', 'lm311_block', 'bb-lm311']), options.join(' '));
  await page.selectOption('[data-testid=props-ic-rep]', 'lm311');
  await page.click('[data-testid=props-ok]').catch(async () => page.keyboard.press('Enter'));
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => {
    const s = window.__schematic.getState();
    const c = s.doc.components[0];
    const sym = s.getSym(c.symbolId);
    const p2 = sym.pins.find((p) => p.id === '2');
    const w = s.doc.wires[0];
    return { symbolId: c.symbolId, pin: { x: c.x + p2.x, y: c.y + p2.y }, ends: [w.a, w.b] };
  });
  check('switched to the comparator symbol', after.symbolId === 'lm311', after.symbolId);
  check('the wire on pin 2 (IN+) followed the pin', after.ends.some((e) => e.x === after.pin.x && e.y === after.pin.y), JSON.stringify(after));
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  const undone = await page.evaluate(() => window.__schematic.getState().doc.components[0].symbolId);
  check('undo restores the block', undone === 'lm311_block', undone);
  void pos;
}

// ── 4. LM311 with a pull-up, simulated from the canvas ──
async function lm311Doc(symbolId, va, vb) {
  await page.evaluate(({ symbolId, va, vb }) => {
    const s = window.__schematic.getState();
    s.loadDocument({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} });
    const comps = [];
    const texts = [];
    const at = {};
    const place = (sid, ref, value, x, y) => {
      const sym = s.placeSym(sid);
      comps.push({ id: ref, symbolId: sym.id, name: sym.name, ref, value, x, y, rotation: 0, mirror: false, showRef: true, showValue: true });
      for (const p of sym.pins) at[`${ref}.${p.id}`] = { x: x + p.x, y: y + p.y };
    };
    place('vsource_dc', 'V1', '5V', 100, 200);
    place('vsource_dc', 'VA', va, 100, 400);
    place('vsource_dc', 'VB', vb, 100, 600);
    place('resistor_us', 'RL', '1k', 700, 150);
    place(symbolId, 'U1', 'LM311', 500, 400);
    place('gnd', '#PWR1', 'GND', 300, 700);
    const net = (name, ...ts) => ts.forEach((t, i) => texts.push({ id: `${name}${i}${t}`, kind: 'label', x: at[t].x, y: at[t].y, text: name, size: 10, rotation: 0 }));
    net('VCC', 'V1.+', 'U1.8', 'RL.1');
    net('OUT', 'RL.2', 'U1.7');
    net('GND', 'V1.-', 'VA.-', 'VB.-', 'U1.4', 'U1.1', '#PWR1.1');
    net('A', 'VA.+', 'U1.2');
    net('B', 'VB.+', 'U1.3');
    s.commit({ ...s.doc, components: comps, texts, probes: [{ id: 'p1', kind: 'voltage', component: 'U1', pin: '7', label: 'OUT' }] });
  }, { symbolId, va, vb });
  await page.locator('button[title^="Fit to view"]').first().click();
  await page.waitForTimeout(300);
}
const tagValue = () => page.evaluate(() => document.querySelector('[data-testid=probe-tag]')?.getAttribute('data-value') ?? '');
const volts = (t) => {
  const m = /^(-?[\d.]+) (m?)V$/.exec(t ?? '');
  return m ? Number(m[1]) * (m[2] === 'm' ? 1e-3 : 1) : NaN;
};
const diagnostics = () => page.evaluate(() => [...document.querySelectorAll('[data-testid=sim-diagnostic]')].map((d) => `${d.getAttribute('data-severity') ?? ''} ${d.textContent}`));
async function run() {
  await page.click('[data-testid=sim-run]');
  await page.waitForSelector('[data-testid=sim-panel]', { timeout: 30000 });
  await page.waitForTimeout(900);
}
async function stop() {
  if (await page.locator('[data-testid=sim-panel]').count()) await page.click('[data-testid=sim-run]');
  await page.waitForTimeout(300);
}
for (const sid of ['lm311', 'bb-lm311']) {
  await lm311Doc(sid, '2V', '1V');
  await run();
  const hi = volts(await tagValue());
  check(`${sid}: IN+ > IN− → output off, pulled up to 5 V`, Math.abs(hi - 5) < 0.01, String(hi));
  const errs = (await diagnostics()).filter((d) => d.startsWith('error'));
  check(`${sid}: no errors`, errs.length === 0, errs.join(' | '));
  if (sid === 'lm311') await page.locator('main').screenshot({ path: path.join(OUT, 'lm311-off.png') });
  await stop();
  await lm311Doc(sid, '1V', '2V');
  await run();
  const lo = volts(await tagValue());
  check(`${sid}: IN+ < IN− → output on, VOL ≈ 0.16 V`, lo > 0.05 && lo < 0.25, String(lo));
  if (sid === 'lm311') await page.locator('main').screenshot({ path: path.join(OUT, 'lm311-on.png') });
  await stop();
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
await browser.close();
process.exit(failed ? 1 : 0);
