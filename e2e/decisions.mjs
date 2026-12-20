// EIM Schematic Lite V2: owner decisions after M6 (Microsoft Edge via playwright-core). Optional
// and self-contained, like sim.mjs: install with `npm install`.
//   1. start the app:  npm run dev -- --port 4317
//   2. run:            cd e2e && npm run decisions
// usage: node decisions.mjs <baseUrl> <outputDir>
//  - library search: exact names and models outrank descriptive keywords (Zoolark before AD9833);
//  - NE555 recovery: a project saved with an unchanged "Edit pins…" copy opens, is reported with a
//    Restore button (nothing automatic), Restore simulates it with unchanged wires, undo reverts;
//  - Zoolark amplitude is labelled Vpk in Properties and in the simulation panel.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output/decisions';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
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
await page.waitForTimeout(600);
const key = async (k) => {
  if (!/^Escape$/.test(k)) await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.keyboard.press(k);
};
const open = async (file) => {
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
  await fc.setFiles(file);
  await page.waitForTimeout(600);
};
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
const diag = () => page.evaluate(() => [...document.querySelectorAll('[data-testid=sim-diagnostic]')].map((d) => `${d.getAttribute('data-code')}: ${d.textContent}`));
const doc = () => page.evaluate(() => window.__schematic.getState().doc);

// ── 1. Search ranking ──
{
  const firstSidebar = async (q) => {
    await page.fill('[data-testid=sidebar-search]', q);
    await page.waitForTimeout(150);
    return page.evaluate(() => document.querySelector('[data-testid=search-results] [data-testid^="sym-"]')?.getAttribute('data-testid'));
  };
  for (const [q, want] of [['Zoolark', 'sym-eim-zoolark'], ['zoolark', 'sym-eim-zoolark'], ['function generator', 'sym-eim-zoolark'], ['NE555', 'sym-ne555'], ['AD9833', null]]) {
    const got = await firstSidebar(q);
    if (want) check(`sidebar search "${q}": first result ${want}`, got === want, got);
    else check(`sidebar search "${q}": first result is the AD9833 module`, /^sym-ad9833-module-/.test(got ?? ''), got);
  }
  await page.fill('[data-testid=sidebar-search]', '');
  await page.mouse.click(800, 500);
  await key('a');
  await page.fill('[data-testid=add-search]', 'Zoolark');
  await page.waitForTimeout(150);
  const row = await page.locator('[role=dialog] button[data-idx="0"]').textContent();
  check('A dialog "Zoolark": Zoolark first', /Zoolark/.test(row) && !/AD9833/.test(row), row);
  await page.fill('[data-testid=add-search]', 'function generator');
  await page.waitForTimeout(150);
  const row2 = await page.locator('[role=dialog] button[data-idx="0"]').textContent();
  check('A dialog "function generator": Zoolark first', /Zoolark/.test(row2), row2);
  await key('Escape');
}

// ── 2. NE555 recovery (project saved with an unchanged "Edit pins…" copy) ──
{
  await open(fileURLToPath(new URL('./v2-fixtures/ne555-old-edit-pins.schematic.json', import.meta.url)));
  const d0 = await doc();
  const u1 = d0.components.find((c) => c.ref === 'U1');
  check('the old project opens with U1 as a custom IC copy', u1?.symbolId === 'ic-mkr0ld1');
  await toggleRun();
  await page.waitForTimeout(1500);
  let dg = await diag();
  check('reported as an unchanged copy of the NE555 Timer', dg.some((x) => /sim-unsupported: .*unchanged copy of the built-in NE555 Timer/.test(x)), JSON.stringify(dg));
  const fix = page.locator('[data-testid=sim-diagnostic-fix]');
  check('a Restore button is offered', (await fix.count()) === 1 && /Restore NE555 Timer/.test(await fix.textContent()));
  check('nothing was changed automatically', (await doc()).components.find((c) => c.ref === 'U1').symbolId === 'ic-mkr0ld1');
  await page.screenshot({ path: path.join(OUT, '1-restore-offered.png') });
  await fix.click();
  const ok = await waitDone();
  const d1 = await doc();
  check('Restore: U1 is the built-in NE555 Timer again', d1.components.find((c) => c.ref === 'U1').symbolId === 'ne555');
  check('Restore: wires unchanged', JSON.stringify(d1.wires) === JSON.stringify(d0.wires));
  check('Restore: the custom copy is dropped from the project', !d1.symbols['ic-mkr0ld1']);
  dg = await diag();
  check('… and the 555 simulates (no unsupported part)', ok && !dg.some((x) => /sim-unsupported|no simulation model/.test(x)), JSON.stringify(dg));
  await page.screenshot({ path: path.join(OUT, '2-restored.png') });
  await stopSim();
  await key('Control+z');
  await page.waitForTimeout(200);
  check('undo brings the copy back (one step)', (await doc()).components.find((c) => c.ref === 'U1').symbolId === 'ic-mkr0ld1');
}

// ── 3. Zoolark amplitude labelled Vpk ──
{
  await open(fileURLToPath(new URL('../examples/v2/27-zoolark-rc-low-pass.schematic.json', import.meta.url)));
  const z = (await doc()).components.find((c) => c.ref === 'Z1');
  await page.evaluate((id) => window.__schematic.getState().setDialog({ type: 'props', id }), z.id);
  await page.waitForTimeout(300);
  // Properties shows the generator fields on the Function Generator page.
  const fg = page.locator('[role=dialog] button:has-text("Function Generator")');
  if (await fg.count()) await fg.first().click();
  await page.waitForSelector('[data-testid=inst-amplitude]');
  const unit = await page.locator('[data-testid=inst-amplitude-unit]').textContent();
  const title = await page.locator('[data-testid=inst-amplitude]').getAttribute('title');
  check('Properties: amplitude unit Vpk', unit === 'Vpk', unit);
  check('Properties: tooltip distinguishes Vpk from Vpp and claims no hardware equivalence', /Vpp = 2 × Vpk/.test(title) && /not yet verified/.test(title), title);
  await page.screenshot({ path: path.join(OUT, '3-zoolark-props.png') });
  await key('Escape');
  await page.waitForTimeout(200);
  await toggleRun();
  await waitDone();
  // Panel: the Function Generator page shows the amplitude field.
  const amp = page.locator('[data-testid=zoolark-amplitude]');
  if (!(await amp.count())) {
    await page.evaluate((id) => {
      const s = window.__schematic.getState();
      const c = s.doc.components.find((x) => x.id === id);
      s.commit({ ...s.doc, components: s.doc.components.map((x) => (x.id === id ? { ...c, config: { ...c.config, instrumentMode: 'function-generator' } } : x)) });
    }, z.id);
    await page.waitForTimeout(400);
  }
  const panelUnit = await page.evaluate(() => document.querySelector('[data-testid=zoolark-amplitude]')?.parentElement?.textContent ?? '');
  check('simulation panel: amplitude in Vpk', /Vpk/.test(panelUnit), panelUnit);
  await stopSim();
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
const failed = results.filter((x) => !x.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
await browser.close();
process.exit(failed.length ? 1 : 0);
