// EIM Schematic Lite browser acceptance checks (Microsoft Edge via playwright-core).
// Optional and self-contained: install with `npm install` inside e2e/ (never part of the app).
//   1. start the app:  npm run dev -- --port 4317   (or: npm run build && npm run preview -- --port 4319)
//   2. run:            cd e2e && npm run dev        (or: npm run pages)
// usage: node acceptance.mjs <baseUrl> <outputDir>
// It runs headless in a fresh temporary browser profile, so your own saved data is never touched.
// Screenshots and downloaded exports go to <outputDir>.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const SHOTS = process.argv[3] ?? 'output';
fs.mkdirSync(SHOTS, { recursive: true });
const TAG = BASE.includes('EIM-Schematic-Lite') ? 'pages' : 'dev';
const TMP = path.join(SHOTS, `tmp-${TAG}`);
fs.mkdirSync(TMP, { recursive: true });
const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  -- ' + info : ''}`);
};

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
const bad = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('response', (r) => r.status() >= 400 && bad.push(`${r.status()} ${r.url()}`));
await page.goto(BASE);
await page.evaluate(() => localStorage.clear());
await page.evaluate(() => new Promise((res) => { const r = indexedDB.deleteDatabase('schematic-lite'); r.onsuccess = r.onerror = r.onblocked = () => res(); }));
await page.reload();
await page.waitForSelector('[data-testid=canvas]');
await page.waitForTimeout(900);

const canvas = page.locator('[data-testid=canvas]');
const box = await canvas.boundingBox();
async function view() {
  const t = await page.$eval('[data-testid=canvas] > g', (g) => g.getAttribute('transform'));
  const [, ox, oy, z] = t.match(/translate\(([-\d.e]+) ([-\d.e]+)\) scale\(([-\d.e]+)\)/).map(Number);
  return { ox, oy, z };
}
let V = await view();
const sx = (x, y) => ({ x: box.x + V.ox + x * V.z, y: box.y + V.oy + y * V.z });
const moveTo = async (x, y) => {
  const p = sx(x, y);
  await page.mouse.move(p.x, p.y, { steps: 2 });
};
const clickAt = async (x, y) => {
  await moveTo(x, y);
  await page.mouse.down();
  await page.mouse.up();
};
const key = (k) => page.keyboard.press(k);
async function wire(...pts) {
  await moveTo(...pts[0]);
  await key('w');
  for (const p of pts.slice(1)) await clickAt(...p);
  await key('Escape');
  await key('Escape');
}
const doc = () => page.evaluate(() => window.__schematic.getState().doc);
async function savedDoc() {
  await page.waitForTimeout(700);
  return page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('schematic-lite:autosave')).project));
}
async function clearAll() {
  await moveTo(-400, -300);
  await key('Control+a');
  await key('Delete');
}
const sceneLines = () =>
  page.$$eval('[data-testid=canvas] line[data-id]', (els) => els.map((e) => ({ id: e.dataset.id, stroke: e.getAttribute('stroke') })));
const dots = () =>
  page.$$eval('[data-testid=canvas] circle[r="3"]', (els) => els.map((e) => ({ at: `${e.getAttribute('cx')},${e.getAttribute('cy')}`, fill: e.getAttribute('fill') })));
async function download(trigger) {
  const [dl] = await Promise.all([page.waitForEvent('download'), trigger()]);
  const file = path.join(TMP, dl.suggestedFilename());
  await dl.saveAs(file);
  return { name: dl.suggestedFilename(), file, text: fs.readFileSync(file, 'utf8') };
}
async function chooseFile(trigger, file) {
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), trigger()]);
  await fc.setFiles(file);
}

// ── Libraries ──
check('Standard Library header', await page.locator('[data-testid=lib-standard]').isVisible());
check('My Library header', await page.locator('[data-testid=lib-mine]').isVisible());
await page.waitForSelector('[data-testid="sym-std-generic-sensor-module"]', { timeout: 5000 }).catch(() => {});
check('official symbols loaded from the manifest', await page.locator('[data-testid="sym-std-generic-sensor-module"]').count() === 1);
check('no library warnings', (await page.evaluate(() => window.__schematic.getState().libraryWarnings)).length === 0);
check('built-in categories renamed', await page.locator('[data-testid="cat-Passive Components"]').count() === 1);
check('EIM Library is its own top-level library (v0.5)', (await page.locator('[data-testid=lib-eim]').count()) === 1);
await page.screenshot({ path: `${SHOTS}/v03-${TAG}-sidebar.png` });

await page.fill('[data-testid=sidebar-search]', 'i2c');
check('search by keyword finds the I²C module', await page.locator('[data-testid=search-results] [data-testid="sym-std-generic-i2c-module"]').count() === 1);
await page.fill('[data-testid=sidebar-search]', 'illustration');
check('search by representation', await page.locator('[data-testid=search-results] [data-testid="sym-std-generic-3pin-module-illustration"]').count() === 1);
await page.fill('[data-testid=sidebar-search]', 'generic modules');
check('search by family', (await page.locator('[data-testid=search-results] [data-testid^="sym-std-"]').count()) === 3);
await page.locator('[data-testid=sidebar-search]').press('Escape');

// A dialog search includes official symbols.
await moveTo(0, 0);
await key('a');
await page.fill('[data-testid=add-search]', 'sensor module');
check('A dialog finds Standard Library symbols', (await page.locator('[role=dialog] button:has-text("Generic Sensor Module")').count()) >= 1);
await key('Escape');

// ── Wire colours ──
await page.click('[data-testid=wire-color-btn]');
await page.click('[data-testid=draw-colors] [aria-label=Red]');
await key('Escape');
check('toolbar shows the active drawing colour', (await page.getAttribute('[data-testid=wire-color-swatch]', 'data-color')) === '#e53935');
await moveTo(0, 0);
await key('w');
await clickAt(0, 0);
await moveTo(100, 0);
const previewStroke = await page.$eval('[data-testid=canvas] polyline', (e) => e.getAttribute('stroke')).catch(() => null);
check('live wire preview uses the drawing colour', previewStroke === '#e53935', String(previewStroke));
await clickAt(100, 0);
await key('Escape');
await key('Escape');
let d = await doc();
check('new wire stored with the drawing colour', d.wires.length === 1 && d.wires[0].color === '#e53935');

// Back to default for new wires.
await page.click('[data-testid=wire-color-btn]');
await page.click('[data-testid=draw-colors] [aria-label="Default theme"]');
await key('Escape');
await wire([50, -50], [50, 0]);
d = await doc();
check('T split keeps the bar colour on both halves', d.wires.filter((w) => w.a.y === 0 && w.b.y === 0).every((w) => w.color === '#e53935') && d.wires.length === 3);
check('stem drawn with default colour', d.wires.some((w) => w.a.x === 50 && w.b.x === 50 && !w.color));
let ds = await dots();
check('mixed colours → neutral theme dot', ds.length === 1 && ds[0].fill === null, JSON.stringify(ds));

// E on hovered wire → dialog, live preview, cancel restores.
await moveTo(50, -25);
await key('e');
await page.waitForSelector('[data-testid=wire-colors]');
await page.click('[data-testid=wire-colors] [aria-label=Red]');
const stem = (await doc()).wires.find((w) => w.a.x === 50 && w.b.x === 50);
let lines = await sceneLines();
check('dialog previews live', lines.find((l) => l.id === stem.id)?.stroke === '#e53935');
await page.click('[data-testid=wire-color-cancel]');
lines = await sceneLines();
check('cancel restores the previous colour', !lines.find((l) => l.id === stem.id)?.stroke);
check('cancel adds no history', (await page.evaluate(() => window.__schematic.getState().future.length)) === 0);
const pastBefore = await page.evaluate(() => window.__schematic.getState().past.length);

await moveTo(50, -25);
await key('e');
await page.click('[data-testid=wire-colors] [aria-label=Red]');
await page.click('[data-testid=wire-color-apply]');
ds = await dots();
check('all branches red → red dot', ds.length === 1 && ds[0].fill === '#e53935', JSON.stringify(ds));
check('apply = one undo step', (await page.evaluate(() => window.__schematic.getState().past.length)) === pastBefore + 1);
await key('Control+z');
d = await doc();
check('undo restores the default stem', !d.wires.find((w) => w.id === stem.id).color);
await key('Control+y');
d = await doc();
check('redo re-applies', d.wires.find((w) => w.id === stem.id).color === '#e53935');

// Double-click a wire opens the dialog; custom hex.
const p = sx(20, 0);
await page.mouse.dblclick(p.x, p.y);
check('double-click opens the wire colour dialog', await page.locator('[data-testid=wire-colors]').isVisible());
await page.fill('[data-testid=wire-colors] input[type=color]', '#123456');
await page.click('[data-testid=wire-color-apply]');
d = await doc();
check('custom hex colour applied to the clicked segment only', d.wires.filter((w) => w.color === '#123456').length === 1);

// Place a resistor, then bulk edit wires + component selection.
await page.fill('[data-testid=sidebar-search]', 'resistor');
await page.click('[data-testid=sym-resistor_us]');
await page.locator('[data-testid=sidebar-search]').press('Escape');
await clickAt(200, 100);
await key('Escape');
await key('Control+a');
await key('e');
const scope = await page.textContent('[data-testid=wire-color-scope]');
check('bulk dialog says which objects are affected', /3 selected wire segments/.test(scope) && /1 other selected object/.test(scope), scope);
await page.click('[data-testid=wire-colors] [aria-label=Blue]');
await page.click('[data-testid=wire-color-apply]');
d = await doc();
check('bulk apply recolours all wires', d.wires.every((w) => w.color === '#1e88e5'));
check('bulk apply leaves the component alone', !d.components[0].color);
await key('Control+a');
await key('e');
await page.click('[data-testid=wire-color-reset]');
d = await doc();
check('reset to default removes the colour', d.wires.every((w) => !w.color));
await key('Control+z');
d = await doc();
check('reset is one undo step', d.wires.every((w) => w.color === '#1e88e5'));
await key('Escape');

// Drag with rubber-band elbows keeps colour.
await clearAll();
await page.fill('[data-testid=sidebar-search]', 'resistor');
await page.click('[data-testid=sym-resistor_us]');
await page.locator('[data-testid=sidebar-search]').press('Escape');
await clickAt(0, 0);
await key('Escape');
d = await doc();
const comp = d.components[0];
const pins = await page.evaluate((c) => {
  const s = window.__schematic.getState();
  return s.getSym(c.symbolId).pins.map((p) => ({ x: c.x + p.x, y: c.y + p.y }));
}, comp);
await page.click('[data-testid=wire-color-btn]');
await page.click('[data-testid=draw-colors] [aria-label=Green]');
await key('Escape');
await wire([pins[1].x, pins[1].y], [pins[1].x + 60, pins[1].y]);
await moveTo(0, 0);
await key('g');
await moveTo(0, 40);
await clickAt(0, 40);
d = await doc();
check('G with elbow: every segment keeps the colour', d.wires.length >= 2 && d.wires.every((w) => w.color === '#43a047'), JSON.stringify(d.wires.map((w) => w.color)));
await page.screenshot({ path: `${SHOTS}/v03-${TAG}-wires.png` });

// Copy/paste keeps colour; save/load.
await key('Control+a');
await key('Control+c');
await moveTo(0, 200);
await key('Control+v');
await clickAt(0, 200);
d = await doc();
check('paste keeps wire colours', d.wires.filter((w) => w.color === '#43a047').length >= 4);
const saved = await savedDoc();
check('autosave contains wire colours', saved.wires.every((w) => w.color === '#43a047'));
await page.reload();
await page.waitForSelector('[data-testid=canvas]');
await page.waitForTimeout(900);
V = await view();
d = await doc();
check('session recovery keeps wire colours', d.wires.length >= 4 && d.wires.every((w) => w.color === '#43a047'));

// Export SVG matches the screen (colours, no overlay).
await key('Control+e').catch(() => {});
if (!(await page.locator('[data-testid=export-go]').isVisible())) await page.click('[data-testid=export]');
await page.click('[role=dialog] button:has-text("SVG")');
const svgOut = await download(() => page.click('[data-testid=export-go]'));
check('SVG export contains the wire colour', svgOut.text.includes('stroke="#43a047"'));
check('SVG export has no editor overlay', !/data-id=|#2563eb|#0ea5e9/.test(svgOut.text));
await page.click('[data-testid=export]');
await page.click('[role=dialog] button:has-text("PNG")');
const pngOut = await download(() => page.click('[data-testid=export-go]'));
check('PNG export downloads', pngOut.name.endsWith('.png') && fs.statSync(pngOut.file).size > 1000);
await page.click('[data-testid=wire-color-btn]');
await page.click('[data-testid=draw-colors] [aria-label="Default theme"]');
await key('Escape');
await clearAll();

// ── Illustrations, ids, resizing ──
await page.click('[data-testid="sym-std-generic-3pin-module-illustration"]');
await clickAt(-100, 0);
await clickAt(100, 0);
await key('Escape');
const ids = await page.$$eval('[data-testid=canvas] [id]', (els) => els.map((e) => e.id));
check('two illustration instances: no duplicate ids on canvas', new Set(ids).size === ids.length, `${ids.length} ids`);
const allIds = await page.$$eval('[id]', (els) => els.map((e) => e.id));
const dupAll = allIds.filter((x, i) => allIds.indexOf(x) !== i);
check('no duplicate ids anywhere on the page (previews + canvas)', dupAll.length === 0, dupAll.slice(0, 5).join());
const fills = await page.$$eval('[data-testid=canvas] rect[fill^="url(#"]', (els) => els.map((e) => e.getAttribute('fill')));
check('illustration gradient references resolve to scoped ids', fills.length > 0 && fills.every((f) => allIds.includes(f.slice(5, -1))));
const ledFill = () => page.$$eval('[data-testid=canvas] circle[fill="#ffca28"]', (els) => els.length);
const monoFill = await ledFill();
await page.click('[data-testid=more-menu]');
await page.click('text=KiCad Inspired');
await key('Escape');
await page.mouse.click(box.x + 5, box.y + box.height - 5);
const kicadFill = await ledFill();
const kicadTheme = await page.evaluate(() => window.__schematic.getState().settings.theme);
check('illustration colours unchanged in another theme', kicadTheme === 'kicad' && monoFill >= 1 && kicadFill === monoFill, `mono ${monoFill} kicad ${kicadFill} theme ${kicadTheme}`);
await page.screenshot({ path: `${SHOTS}/v03-${TAG}-kicad-theme.png` });
await page.evaluate(() => window.__schematic.getState().setSettings({ theme: 'monochrome' }));

d = await doc();
const ill = d.components[0];
const illPins = await page.evaluate((c) => window.__schematic.getState().getSym(c.symbolId).pins.map((p) => ({ x: c.x + p.x, y: c.y + p.y })), ill);
await wire([illPins[0].x, illPins[0].y], [illPins[0].x, illPins[0].y + 40], [illPins[0].x - 60, illPins[0].y + 40]);
await moveTo(ill.x, ill.y - 10);
await key('e');
await page.fill('[data-testid=props-size]', '200');
await page.check('[data-testid=props-show-product]');
await page.click('[data-testid=props-ok]');
d = await doc();
const big = d.components.find((c) => c.id === ill.id);
check('size field stores scale 2', big.scale === 2);
const bigPin = { x: big.x + (illPins[0].x - ill.x) * 2, y: big.y + (illPins[0].y - ill.y) * 2 };
check('wire follows the resized pin', d.wires.some((w) => (w.a.x === bigPin.x && w.a.y === bigPin.y) || (w.b.x === bigPin.x && w.b.y === bigPin.y)));
check('wires stay orthogonal after resize', d.wires.every((w) => w.a.x === w.b.x || w.a.y === w.b.y));
await page.screenshot({ path: `${SHOTS}/v03-${TAG}-illustration.png` });
await key('Control+z');
d = await doc();
check('resize is one undo step', !d.components.find((c) => c.id === ill.id).scale);
await clearAll();

// ── Library actions ──
await page.hover('[data-testid="sym-std-generic-sensor-module"]'); await page.click('[data-testid="sym-menu-std-generic-sensor-module"]');
check('official symbol menu has no delete', (await page.locator('[data-testid=tile-delete]').count()) === 0);
const symFile = await download(() => page.click('[data-testid=tile-export]'));
check('export symbol downloads .symbol.json', symFile.name.endsWith('.symbol.json') && JSON.parse(symFile.text).format === 'schematic-lite-symbol');
check('exported file has no runtime official flag', !symFile.text.includes('"official"'));
await page.hover('[data-testid="sym-std-generic-sensor-module"]'); await page.click('[data-testid="sym-menu-std-generic-sensor-module"]');
await page.click('[data-testid=tile-duplicate]');
await page.waitForTimeout(300);
let mine = await page.evaluate(() => Object.keys(window.__schematic.getState().customLibrary));
check('duplicate to My Library creates a new id', mine.length === 1 && mine[0] !== 'std-generic-sensor-module', mine.join());
check('official definition unchanged', (await page.evaluate(() => window.__schematic.getState().officialLibrary['std-generic-sensor-module'].name)) === 'Generic Sensor Module');

// Import the official symbol file: protected id → keep both.
await page.click('[data-testid=lib-import]');
await chooseFile(() => page.click('[data-testid=import-choose]'), symFile.file);
await page.waitForSelector('[data-testid=import-list]');
check('protected conflict offers keep both / skip only', (await page.locator('[data-testid="conflict-std-generic-sensor-module"] option[value=replace]').count()) === 0);
await page.click('[data-testid=import-run]');
check('summary reports a renamed copy', await page.waitForSelector('[data-testid=sum-renamed]', { timeout: 5000 }).then(() => true, () => false));
await page.click('[data-testid=import-done]');
mine = await page.evaluate(() => Object.keys(window.__schematic.getState().customLibrary));
check('My Library now has 2 symbols; official untouched', mine.length === 2 && !mine.includes('std-generic-sensor-module'));

// Library pack export / import with replace.
await page.click('[data-testid=lib-export]');
const pack = await download(() => page.click('[data-testid=export-library-run]'));
check('library pack exported', pack.name.endsWith('.library.json') && JSON.parse(pack.text).symbols.length === 2);
await page.click('[data-testid=lib-import]');
await chooseFile(() => page.click('[data-testid=import-choose]'), pack.file);
await page.waitForSelector('[data-testid=import-list]');
const sel = page.locator('[data-testid^=conflict-]');
check('pack conflicts listed for My Library ids', (await sel.count()) === 2);
await sel.first().selectOption('replace');
await page.click('[data-testid=import-run]');
const summary = await page.textContent('[data-testid=import-summary]');
check('pack summary: replaced 1, skipped 1', /Replaced: 1/.test(summary) && /Skipped: 1/.test(summary), summary.replace(/\s+/g, ' '));
await page.click('[data-testid=import-done]');
check('no personal symbols deleted', (await page.evaluate(() => Object.keys(window.__schematic.getState().customLibrary).length)) === 2);

// Malicious file rejected.
const evil = JSON.parse(symFile.text);
evil.symbol.id = 'evil';
evil.symbol.body = '<rect onload="alert(1)"/><image href="https://example.com/x.png"/>';
const evilFile = path.join(TMP, 'evil.symbol.json');
fs.writeFileSync(evilFile, JSON.stringify(evil));
await page.click('[data-testid=lib-import]');
await chooseFile(() => page.click('[data-testid=import-choose]'), evilFile);
const err = await page.textContent('[data-testid=import-error]').catch(() => '');
check('unsafe symbol file rejected with a reason', /event handler|external/.test(err), err);
await key('Escape');
await page.screenshot({ path: `${SHOTS}/v03-${TAG}-mylibrary.png` });

// Place an official symbol, save project, reopen without the library → still renders.
await page.click('[data-testid="sym-std-generic-i2c-module"]');
await clickAt(0, 0);
await key('Escape');
const proj = await savedDoc();
check('project embeds the official symbol definition', !!proj.symbols['std-generic-i2c-module'] && !JSON.stringify(proj).includes('"official"'));

console.log(`\nerrors: ${errors.length ? errors.join(' | ') : 'none'}`);
console.log(`HTTP >= 400: ${bad.length ? bad.join(' | ') : 'none'}`);
check('no console errors', errors.length === 0);
check('no failed requests', bad.length === 0);
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
await browser.close();
process.exit(failed.length ? 1 : 0);
