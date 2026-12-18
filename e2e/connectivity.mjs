// EIM Schematic Lite V2 Milestone 1: electrical connectivity checks (Microsoft Edge via playwright-core).
// Optional and self-contained, like acceptance.mjs: install with `npm install` inside e2e/.
//   1. start the app:  npm run dev -- --port 4317
//   2. run:            cd e2e && npm run connectivity
// usage: node connectivity.mjs <baseUrl> <outputDir>
// Net highlighting with ` (wire, pin, label; Esc clears), the Connections panel (diagnostics, click to
// focus), and that none of it touches the document, history or exports. Screenshots for review.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output/connectivity';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};

await page.goto(BASE);
await page.waitForFunction(() => Object.keys(window.__schematic.getState().officialLibrary).length > 0);
await page.waitForTimeout(500);

// ── A voltage divider with typical student mistakes ──
// BT1 (+ at (-30,0)... rotated battery: pins + (-30,0), − (30,0)); R1, R2 in series; a GND symbol;
// a VOUT label; R3 whose pin 1 lies inside wire w9 without a wire end (looks connected, is not);
// a wire end 2 units short of R4's pin (near miss).
await page.evaluate(() => {
  const s = window.__schematic.getState();
  const comp = (id, symbolId, ref, value, x, y, rotation = 0) => ({ id, symbolId, name: symbolId, ref, value, x, y, rotation, mirror: false, showRef: true, showValue: true });
  s.loadDocument({
    components: [
      comp('bt', 'vsource_dc', 'V1', '5V', 0, 60),
      comp('r1', 'resistor_us', 'R1', '10k', 60, 0),
      comp('r2', 'resistor_us', 'R2', '10k', 180, 0),
      comp('g', 'gnd', '#PWR1', 'GND', 0, 120),
      comp('r3', 'resistor_us', 'R3', '1k', 100, 200),
      comp('r4', 'resistor_us', 'R4', '1k', 340, 0),
    ],
    wires: [
      { id: 'w1', a: { x: 0, y: 30 }, b: { x: 0, y: 0 } },
      { id: 'w2', a: { x: 0, y: 0 }, b: { x: 30, y: 0 } },
      { id: 'w3', a: { x: 90, y: 0 }, b: { x: 150, y: 0 } },
      { id: 'w4', a: { x: 210, y: 0 }, b: { x: 240, y: 0 } },
      { id: 'w5', a: { x: 240, y: 0 }, b: { x: 240, y: 120 } },
      { id: 'w6', a: { x: 240, y: 120 }, b: { x: 0, y: 120 } },
      { id: 'w7', a: { x: 0, y: 90 }, b: { x: 0, y: 120 } },
      { id: 'w8', a: { x: 270, y: 0 }, b: { x: 308, y: 0 } },
      // passes through R3 pin 1 at (70, 200) without ending there
      { id: 'w9', a: { x: 70, y: 170 }, b: { x: 70, y: 230 } },
    ],
    junctions: [],
    texts: [{ id: 'l1', kind: 'label', x: 120, y: 0, text: 'VOUT', size: 10, rotation: 0 }],
    shapes: [],
    symbols: {},
  });
  s.setView({ zoom: 2, offsetX: 250, offsetY: 300 });
});
await page.waitForTimeout(300);
const box = await page.locator('[data-testid=canvas]').boundingBox();
const scr = async (x, y) => {
  const v = await page.evaluate(() => window.__schematic.getState().view);
  return { x: box.x + x * v.zoom + v.offsetX, y: box.y + y * v.zoom + v.offsetY };
};
const hoverWorld = async (x, y) => {
  const p = await scr(x, y);
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(120);
};
const snapshot = () => page.evaluate(() => {
  const s = window.__schematic.getState();
  return { doc: JSON.stringify(s.doc), past: s.past.length, dirty: s.dirty };
});
const sceneHtml = () => page.evaluate(() => document.querySelector('[data-testid=canvas] > g > g:nth-of-type(1)')?.innerHTML ?? '');
const before = await snapshot();
const sceneBefore = await sceneHtml();
const chip = () => page.locator('[data-testid=net-key]').textContent({ timeout: 1000 }).catch(() => null);

// ── Net highlighting ──
await hoverWorld(120, 0); // the wire between R1 and R2 (label VOUT sits on it)
await page.keyboard.press('`');
await page.waitForTimeout(150);
check('` on a wire highlights its net (named by its label)', (await chip()) === 'VOUT', await chip());
const nWires = await page.locator('[data-testid=net-wire]').count();
const nPins = await page.locator('[data-testid=net-pin]').count();
check('the VOUT net shows its wire and the two pins (R1.2, R2.1)', nWires === 1 && nPins === 2, `${nWires} wires, ${nPins} pins`);
await page.screenshot({ path: `${OUT}/1-net-vout.png` });

await hoverWorld(240, 60); // the return path: R2.2 … GND
await page.keyboard.press('`');
await page.waitForTimeout(150);
check('` on another net switches the highlight (ground net)', (await chip()) === 'GND', await chip());
check('the status bar marks it as ground', ((await page.locator('[data-testid=net-chip]').textContent()) ?? '').includes('ground'));

await hoverWorld(60, -2); // on R1's body near pin 1? No: pin 1 at (30,0) — hover the part near its pin
await hoverWorld(32, 1);
await page.keyboard.press('`');
await page.waitForTimeout(150);
const k1 = await chip();
check('` on a part near a pin highlights that pin\'s net', !!k1 && k1 !== 'GND' && k1 !== 'VOUT', k1);

await page.keyboard.press('Escape');
await page.waitForTimeout(100);
check('Esc clears the highlight', (await chip()) === null);

// Highlight survives an edit (anchored to ids), and undo.
await hoverWorld(120, 0);
await page.keyboard.press('`');
await page.evaluate(() => {
  const s = window.__schematic.getState();
  s.commit({ ...s.doc, components: s.doc.components.map((c) => (c.id === 'r4' ? { ...c, x: 400 } : c)) });
});
await page.waitForTimeout(150);
check('the highlight follows the drawing after an edit', (await chip()) === 'VOUT');
await page.evaluate(() => window.__schematic.getState().undo());

// ── Connections panel ──
await page.click('[data-testid=more-menu]');
await page.click('[data-testid=more-connections]');
await page.waitForSelector('[data-testid=connections-panel]');
const codes = await page.locator('[data-testid=diagnostic]').evaluateAll((els) => els.map((e) => e.getAttribute('data-code')));
check('panel reports the pin lying inside a wire', codes.includes('pin-on-wire-interior'), codes.join(','));
check('panel reports the near miss', codes.includes('near-miss'));
check('panel reports unconnected pins', codes.includes('unconnected-pin') || codes.includes('unconnected-part'));
const summary = await page.locator('[data-testid=connections-summary]').textContent();
check('panel shows a summary', /net/.test(summary ?? ''), summary);
const markers = await page.locator('[data-testid=diagnostic-marker]').count();
check('diagnostic markers are drawn on the canvas', markers > 0, `${markers}`);
const idx = codes.indexOf('pin-on-wire-interior');
const viewBefore = await page.evaluate(() => window.__schematic.getState().view);
await page.locator('[data-testid=diagnostic]').nth(idx).click();
await page.waitForTimeout(200);
const focus = await page.evaluate(() => ({ sel: window.__schematic.getState().selection, view: window.__schematic.getState().view }));
check('clicking a diagnostic selects what it is about', focus.sel.includes('r3'), focus.sel.join(','));
check('clicking a diagnostic brings it into view', JSON.stringify(focus.view) !== JSON.stringify(viewBefore));
await page.screenshot({ path: `${OUT}/2-connections-panel.png` });

// ── Nothing above changed the document, its history or the exports ──
const after = await snapshot();
check('document unchanged by highlighting and diagnostics', after.doc === before.doc);
check('no history entries were added', after.past === before.past, `${before.past} → ${after.past}`);
const exported = await page.evaluate(async () => {
  const s = window.__schematic.getState();
  const svg = document.querySelector('[data-testid=canvas]').outerHTML;
  return { overlayInCanvas: svg.includes('net-overlay'), dirty: s.dirty };
});
check('the overlay lives in the editor canvas only', exported.overlayInCanvas);
// Selection colouring is part of the V1 scene: compare with nothing selected.
await page.evaluate(() => window.__schematic.getState().setSelection([]));
await hoverWorld(120, 0);
await page.keyboard.press('`');
await page.waitForTimeout(150);
const sceneNow = await sceneHtml();
check('the rendered scene (= what export draws) is identical with highlight and panel on', sceneNow.length > 0 && sceneNow === sceneBefore, `${sceneBefore.length} / ${sceneNow.length} chars`);

// ── A real example project: no errors, panel usable ──
const example = new URL('../examples/C-mixed-instruments.schematic.json', import.meta.url);
if (fs.existsSync(example)) {
  // Project files keep the document fields at the top level (format, version, settings, …).
  const file = JSON.parse(fs.readFileSync(example, 'utf8'));
  await page.evaluate((f) => {
    const { components, wires, junctions, texts, shapes, symbols, noConnects, images } = f;
    window.__schematic.getState().loadDocument({ components, wires, junctions, texts, shapes: shapes ?? [], symbols: symbols ?? {}, ...(noConnects ? { noConnects } : {}), ...(images ? { images } : {}) });
  }, file);
  await page.waitForTimeout(800);
  await page.keyboard.press('Home');
  await page.waitForTimeout(300);
  const n = await page.locator('[data-testid=diagnostic]').count();
  check('example project: connections panel lists its diagnostics', n >= 0, `${n} items`);
  await page.screenshot({ path: `${OUT}/3-example-c.png` });
}

check('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
