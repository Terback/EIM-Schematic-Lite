// Battery Pack and instrument search aliases (V2, Microsoft Edge via playwright-core).
// usage: node battery-aliases.mjs <baseUrl> <outputDir>
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4173/EIM-Schematic-Lite/';
const OUT = process.argv[3] ?? 'output/battery-aliases';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('dialog', (d) => d.accept());
const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};
await page.goto(BASE);
await page.waitForFunction(() => Object.keys(window.__schematic?.getState().officialLibrary ?? {}).length > 0, null, { timeout: 30000 });
await page.waitForTimeout(600);

const search = async (q) => {
  await page.fill('[data-testid=sidebar-search]', q);
  await page.waitForTimeout(250);
  return page.evaluate(() => [...document.querySelectorAll('[data-testid=search-results] [data-testid^="sym-"]')].map((e) => e.getAttribute('data-testid').slice(4)).filter((id) => !id.startsWith('menu-')));
};
const has = (ids, id) => ids.includes(id);
check('"power supply" finds MEGO', has(await search('power supply'), 'eim-mego'));
check('"oscilloscope" finds Zoolark', has(await search('oscilloscope'), 'eim-zoolark'));
check('"function generator" finds Zoolark', has(await search('function generator'), 'eim-zoolark'));
check('"multimeter" finds VEGO', has(await search('multimeter'), 'eim-vego'));
const bat = await search('battery');
check('"battery" finds the schematic battery and the Battery Pack', has(bat, 'battery') && has(bat, 'bb-battery-2aa'), bat.slice(0, 5).join(' '));
const dc = await search('DC voltage source');
check('schematic sources stay in the results (DC voltage source)', dc.some((id) => id.startsWith('vsource')) && has(dc, 'eim-mego'), dc.slice(0, 5).join(' '));
await page.fill('[data-testid=sidebar-search]', '');

// Place a Battery Pack (default 2 × AA) and edit it.
await page.evaluate(() => {
  const s = window.__schematic.getState();
  s.loadDocument({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} });
  s.startPlace ? s.startPlace('bb-battery-2aa') : null;
});
await page.evaluate(async () => {
  const s = window.__schematic.getState();
  const sym = s.placeSym('bb-battery-2aa');
  const c = { id: 'bt', symbolId: sym.id, name: sym.name, ref: 'BT1', value: '2 × AA', x: 400, y: 300, rotation: 0, mirror: false, showRef: true, showValue: false };
  s.commit({ ...s.doc, components: [c] });
});
await page.waitForTimeout(300);
await page.evaluate(() => window.__schematic.getState().setDialog({ type: 'props', id: 'bt' }));
await page.waitForSelector('[data-testid=props-battery]');
const options = await page.locator('[data-testid=props-battery] option').allTextContents();
check('exactly the five pack types are offered', options.length === 5 && /1 × AA.*1\.5 V/.test(options[0]) && /9\.0 V/.test(options[4]), options.join(' | '));
check('the voltage is read-only and follows the type', (await page.locator('[data-testid=props-battery-voltage]').textContent()) === '3.0 V' && (await page.locator('[data-testid=props-value]').count()) === 0);
check('the MEGO suggestion is shown', /Need an adjustable voltage\? Use EIM MEGO Portable Power Supply\./.test((await page.locator('[data-testid=props-battery-mego]').textContent()) ?? ''));
await page.selectOption('[data-testid=props-battery]', 'bb-battery-4aa');
check('4 × AA shows 6.0 V', (await page.locator('[data-testid=props-battery-voltage]').textContent()) === '6.0 V');
await page.screenshot({ path: path.join(OUT, '01-properties.png') });
await page.click('[data-testid=props-ok]');
await page.waitForTimeout(300);
const c = await page.evaluate(() => window.__schematic.getState().doc.components[0]);
check('OK swaps to the 4 × AA pack, same id and position', c.symbolId === 'bb-battery-4aa' && c.id === 'bt' && c.x === 400 && c.y === 300, `${c.symbolId} ${c.value}`);
await page.evaluate(() => window.__schematic.getState().setDialog({ type: 'props', id: 'bt' }));
await page.waitForSelector('[data-testid=props-add-mego]');
await page.click('[data-testid=props-add-mego]');
await page.waitForTimeout(300);
const tool = await page.evaluate(() => window.__schematic.getState().tool);
check('Add MEGO starts placing a MEGO', tool.kind === 'place' && tool.symbolId === 'eim-mego', JSON.stringify(tool).slice(0, 60));
await page.keyboard.press('Escape');
await page.screenshot({ path: path.join(OUT, '02-placed.png') });

check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
