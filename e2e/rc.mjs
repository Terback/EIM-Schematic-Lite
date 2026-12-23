// EEDraw release-candidate checks (Microsoft Edge via playwright-core). Read-only: it
// changes nothing on the server and uses a fresh browser profile. Run it against any build / base
// path, e.g. the local production preview or, after an approved deployment, the live site.
// usage: node rc.mjs <baseUrl> <outputDir> [storage namespace, default schematic-lite]
//  - every request succeeds and stays on the site's origin, under the base path (assets, library
//    manifest, simulation workers, the lazily loaded equation renderer);
//  - product name, stage badge and tagline;
//  - browser storage: only `<namespace>:*` keys and the `<namespace>` IndexedDB (with another
//    namespace, V1 data under `schematic-lite:*` on the same origin is neither restored nor changed);
//  - autosave restores the work after a reload;
//  - experiments open fitted into view; DC and transient simulation (worker), Compare panel, Help.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.argv[2] ?? 'http://localhost:4173/EIM-Schematic-Lite/';
const OUT = process.argv[3] ?? 'output/rc';
const NS = process.argv[4] ?? 'schematic-lite';
fs.mkdirSync(OUT, { recursive: true });
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const origin = new URL(BASE).origin;
const basePath = new URL(BASE).pathname;

// Work as V1 would have left it on the same origin: it must stay untouched.
const v1Project = fs.readFileSync(path.join(ROOT, 'examples', 'A-led-breadboard.schematic.json'), 'utf8');
const V1_AUTOSAVE = JSON.stringify({ project: v1Project, fileName: 'v1-marker.schematic.json', dirty: true });
const V1_PREFS = JSON.stringify({ sidebarOpen: false, recent: ['v1-marker.schematic.json'] });

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
await ctx.addInitScript(
  ([a, p, ns]) => {
    delete window.showOpenFilePicker;
    delete window.showSaveFilePicker;
    if (ns !== 'schematic-lite' && localStorage.getItem('schematic-lite:autosave') === null) {
      localStorage.setItem('schematic-lite:autosave', a);
      localStorage.setItem('schematic-lite:prefs', p);
    }
  },
  [V1_AUTOSAVE, V1_PREFS, NS],
);
const page = await ctx.newPage();
const errors = [];
const bad = [];
const requests = [];
page.on('dialog', (d) => d.accept());
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('requestfailed', (r) => bad.push(`${r.url()} ${r.failure()?.errorText}`));
page.on('response', (r) => r.status() >= 400 && bad.push(`${r.url()} ${r.status()}`));
page.on('request', (r) => requests.push(r.url()));
const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};

const t0 = Date.now();
await page.goto(BASE);
await page.waitForFunction(() => Object.keys(window.__schematic?.getState().officialLibrary ?? {}).length > 0, null, { timeout: 30000 });
const loadMs = Date.now() - t0;
await page.waitForTimeout(800);
const state = () => page.evaluate(() => { const s = window.__schematic.getState(); return { doc: s.doc, fileName: s.fileName, dirty: s.dirty }; });

// ── 1. Branding ──
check('page title', (await page.title()) === 'EEDraw – Free Online Circuit Simulator & Schematic Editor | EIM Technology', await page.title());
const brand = await page.evaluate(() => {
  const vis = (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' ? { text: e.textContent, px: parseFloat(cs.fontSize) } : null; };
  return { title: document.querySelector('[data-testid=brand]')?.getAttribute('title'), name: vis('[data-testid=brand-name]'), by: vis('[data-testid=brand-by]'), badge: vis('[data-testid=beta-badge]') };
});
check('toolbar shows EEDraw with a Beta badge', brand.name?.text === 'EEDraw' && brand.badge?.text === 'Beta', JSON.stringify(brand));
check('"by EIM Technology" is visible under the name (readable size)', brand.by?.text === 'by EIM Technology' && brand.by.px >= 10, JSON.stringify(brand.by));
check('the tagline is on the brand', brand.title === 'EEDraw by EIM Technology (Beta): Draw. Build. Simulate. Learn.', brand.title);
check('the EIM logo loads from the base path', await page.evaluate(() => { const i = document.querySelector('[data-testid=brand] img'); return !!i && i.complete && i.naturalWidth > 0; }));
const lib = await page.evaluate(() => Object.keys(window.__schematic.getState().officialLibrary).length);
check('Standard / EIM Library loaded from the base path', lib >= 40, `${lib} symbols in ${loadMs} ms`);
await page.screenshot({ path: path.join(OUT, '01-start.png') });

// ── 2. Storage isolation ──
const st0 = await state();
if (NS !== 'schematic-lite') {
  check('V1 autosave on the same origin is not restored', st0.fileName !== 'v1-marker.schematic.json' && st0.doc.components.length === 0, `${st0.fileName} ${st0.doc.components.length} parts`);
  check('V1 preferences are not applied', await page.evaluate(() => !window.__schematic.getState().recent.includes('v1-marker.schematic.json')));
}

// ── 3. Experiments → RC charge / discharge (transient in a worker) ──
await page.click('[data-testid=more-menu]');
await page.click('[data-testid=more-experiments]');
await page.click('[data-testid=experiment][data-id="36-rc-charge-discharge"] [data-testid=experiment-solution]');
await page.waitForTimeout(800);
const st1 = await state();
check('an experiment opens (bundled examples load)', st1.doc.components.length >= 4, `${st1.fileName}`);
const inView = await page.evaluate(() => {
  const s = window.__schematic.getState();
  const { zoom, offsetX, offsetY } = s.view;
  const { width, height } = s.viewport;
  return s.doc.components.every((c) => { const x = c.x * zoom + offsetX; const y = c.y * zoom + offsetY; return x >= 0 && y >= 0 && x <= width && y <= height; });
});
check('the opened experiment is fitted into view', inView);
await page.click('[data-testid=sim-run]');
await page.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: 60000 });
const wave = await page.locator('[data-testid=wave-status]').textContent();
check('transient simulation runs in a worker', requests.some((u) => /assets\/.*[Ww]orker.*\.js/.test(u) && u.startsWith(origin + basePath)), wave.trim());
await page.screenshot({ path: path.join(OUT, '02-transient.png') });
await page.keyboard.press('Escape');
await page.waitForTimeout(300);

// ── 4. Compare panel (opened with the experiment) ──
await page.waitForSelector('[data-testid=compare-summary]');
const summary = await page.locator('[data-testid=compare-summary]').textContent();
check('Compare: the build matches its template', /matches/.test(summary), summary);
await page.click('[data-testid=compare-sim-run]');
await page.waitForFunction(() => { const r = document.querySelector('[data-testid=compare-sim-result]'); return r && r.getAttribute('data-status') !== 'running'; }, null, { timeout: 60000 });
const simStatus = await page.locator('[data-testid=compare-sim-result]').getAttribute('data-status');
check('Compare simulations: same results', simStatus === 'match', simStatus);
await page.screenshot({ path: path.join(OUT, '03-compare.png') });
await page.click('[data-testid=compare-close]');

// ── 5. Autosave: the Beta's own work survives a reload ──
await page.waitForTimeout(1500);
const keys = await page.evaluate(() => Object.keys(localStorage));
const own = keys.filter((k) => k.startsWith(`${NS}:`));
check('autosave and preferences use the storage namespace', own.includes(`${NS}:autosave`) && own.includes(`${NS}:prefs`), own.join(' '));
if (NS !== 'schematic-lite') {
  check('no new key outside the namespace', keys.every((k) => k.startsWith(`${NS}:`) || k === 'schematic-lite:autosave' || k === 'schematic-lite:prefs'), keys.join(' '));
  const v1 = await page.evaluate(() => [localStorage.getItem('schematic-lite:autosave'), localStorage.getItem('schematic-lite:prefs')]);
  check('V1 data on the same origin is unchanged byte for byte', v1[0] === V1_AUTOSAVE && v1[1] === V1_PREFS);
}
const dbs = await page.evaluate(async () => (indexedDB.databases ? (await indexedDB.databases()).map((d) => d.name) : null));
check('My Library uses the namespace database', dbs === null || (dbs.every((n) => n === NS || (NS === 'schematic-lite')) ), JSON.stringify(dbs));
await page.reload();
await page.waitForFunction(() => Object.keys(window.__schematic?.getState().officialLibrary ?? {}).length > 0, null, { timeout: 30000 });
await page.waitForTimeout(600);
const st2 = await state();
check('after a reload autosave restores the work', st2.fileName === st1.fileName && st2.doc.components.length === st1.doc.components.length, `${st2.fileName}`);

// ── 6. DC simulation ──
await page.click('[data-testid=more-menu]');
await page.click('[data-testid=more-experiments]');
await page.click('[data-testid=experiment][data-id="29-divider"] [data-testid=experiment-solution]');
await page.waitForTimeout(800);
await page.click('[data-testid=sim-run]');
await page.waitForSelector('[data-testid=sim-panel]', { timeout: 30000 });
await page.waitForTimeout(800);
const tags = await page.evaluate(() => [...document.querySelectorAll('[data-testid=probe-tag]')].map((e) => e.getAttribute('data-value')));
check('DC simulation: the divider reads 6.000 V', tags.some((v) => /^6\.000 ?V$/.test(v ?? '')), tags.join(' '));
await page.screenshot({ path: path.join(OUT, '04-dc.png') });
await page.click('[data-testid=sim-run]');
await page.waitForTimeout(300);

// ── 7. Equation renderer (lazy chunk) ──
await page.click('[data-testid=shapes-menu]');
await page.click('[data-testid=shape-equation]');
await page.waitForSelector('[data-testid=eq-latex]');
await page.waitForFunction(() => !document.querySelector('[data-testid=eq-preview]').textContent.includes('Loading'), null, { timeout: 30000 });
check('the equation renderer loads from the base path', requests.some((u) => /mathjax/i.test(u) && u.startsWith(origin + basePath)));
await page.keyboard.press('Escape');
await page.waitForTimeout(300);

// ── 8. Help ──
await page.evaluate(() => window.__schematic.getState().setDialog({ type: 'help' }));
await page.waitForTimeout(300);
const about = await page.locator('[data-testid=help-about]').textContent();
check('Help shows the product, the attribution, the Beta and the tagline', /^EEDraw by EIM Technology · Beta · Draw\. Build\. Simulate\. Learn\./.test(about), about);
await page.keyboard.press('Escape');

// ── 9. Requests ──
const foreign = requests.filter((u) => !u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:'));
check('every request succeeded', bad.length === 0, bad.join(' | '));
check('no request leaves the site', foreign.length === 0, foreign.join(' '));
const outside = requests.filter((u) => u.startsWith(origin) && !new URL(u).pathname.startsWith(basePath));
check('every file comes from under the base path', outside.length === 0, outside.join(' '));
check('no page errors', errors.length === 0, errors.join(' | '));

await browser.close();
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} passed`);
process.exit(passed === results.length ? 0 : 1);
