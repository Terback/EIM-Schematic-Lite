// EIM Schematic Lite v0.6 math equation checks (Microsoft Edge via playwright-core).
// Optional and self-contained, like acceptance.mjs: install with `npm install` inside e2e/.
//   node equations.mjs <app url> <output folder>
// Draws a voltage divider, annotates it with its equation (template, edit, size, colour,
// duplicate with a numerical example), then checks interaction, persistence and export.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output-equations';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
await ctx.addInitScript(() => {
  delete window.showOpenFilePicker;
  delete window.showSaveFilePicker;
});
const page = await ctx.newPage();
const errors = [];
const requests = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('dialog', (d) => d.accept());
page.on('request', (r) => requests.push(r.url()));

const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};
const state = () =>
  page.evaluate(() => {
    const s = window.__schematic.getState();
    return { doc: s.doc, selection: s.selection, tool: s.tool.kind, dialog: s.dialog?.type ?? null, past: s.past.length };
  });
const eqs = async () => (await state()).doc.shapes.filter((s) => s.type === 'equation');
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined).sort(([a], [b]) => a.localeCompare(b))) : x));

await page.goto(BASE);
await page.waitForFunction(() => !!window.__schematic);
await page.waitForTimeout(400);
await page.evaluate(() => window.__schematic.getState().setView({ zoom: 1.5, offsetX: 450, offsetY: 400 }));
const box = await page.locator('[data-testid=canvas]').boundingBox();
const scr = async (x, y) => {
  const v = await page.evaluate(() => window.__schematic.getState().view);
  return { x: box.x + v.offsetX + x * v.zoom, y: box.y + v.offsetY + y * v.zoom };
};
const move = async (x, y) => {
  const p = await scr(x, y);
  await page.mouse.move(p.x, p.y, { steps: 2 });
};
const clickAt = async (x, y, opts = {}) => {
  const p = await scr(x, y);
  await page.mouse.click(p.x, p.y, opts);
};
const drag = async (a, b) => {
  const pa = await scr(a[0], a[1]);
  const pb = await scr(b[0], b[1]);
  await page.mouse.move(pa.x, pa.y);
  await page.mouse.down();
  await page.mouse.move((pa.x + pb.x) / 2, (pa.y + pb.y) / 2, { steps: 4 });
  await page.mouse.move(pb.x, pb.y, { steps: 4 });
  await page.mouse.up();
};
const key = (k) => page.keyboard.press(k);
async function wire(...pts) {
  await move(...pts[0]);
  await key('w');
  for (const p of pts.slice(1)) await clickAt(...p);
  await key('Escape');
  await key('Escape');
}
async function place(id, x, y, rotate = false) {
  await page.click(`[data-testid="sym-${id}"]`);
  await move(x, y);
  if (rotate) await key('r');
  await clickAt(x, y);
  await key('Escape');
}
const centre = (s) => [s.x + s.w / 2, s.y + s.h / 2];

// ── 1. Voltage divider ──
await clickAt(-200, 250);
await place('vsource_dc', 0, 0);
await place('resistor_us', 120, -60, true);
await place('resistor_us', 120, 60, true);
await place('gnd', 0, 150);
await wire([0, -30], [0, -90], [120, -90]);
await wire([120, -30], [120, 30]);
await wire([120, 90], [120, 120], [0, 120]);
await wire([0, 30], [0, 150]);
await wire([120, 0], [200, 0]);
let st = await state();
check('voltage divider drawn: source, two resistors, ground and wires', st.doc.components.length === 4 && st.doc.wires.length >= 7, `${st.doc.components.length} parts, ${st.doc.wires.length} wires`);
const wiresBefore = canon(st.doc.wires);
check('the equation renderer is not loaded before it is needed', !requests.some((u) => /mathjax/i.test(u)));

// ── 2–3. Shapes → Math Equation, voltage-divider template ──
await page.click('[data-testid=shapes-menu]');
check('Shapes menu offers Math Equation', (await page.locator('[data-testid=shape-equation]').textContent()).includes('Math Equation'));
await page.click('[data-testid=shape-equation]');
await page.waitForSelector('[data-testid=eq-latex]');
await page.waitForFunction(() => !document.querySelector('[data-testid=eq-preview]').textContent.includes('Loading'));
check('renderer loaded on demand from the app itself (no other hosts)', requests.some((u) => /mathjaxRender/.test(u)) && requests.every((u) => u.startsWith(new URL(BASE).origin) || u.startsWith('data:')), requests.filter((u) => !u.startsWith(new URL(BASE).origin)).join(' '));
await page.fill('[data-testid=eq-latex]', '\\frac{1}{');
await page.waitForSelector('[data-testid=eq-error]');
check('invalid LaTeX: clear message, Insert disabled', /Missing close brace/.test(await page.textContent('[data-testid=eq-error]')) && (await page.isDisabled('[data-testid=eq-ok]')));
await page.fill('[data-testid=eq-latex]', '\\href{https://example.com}{x}');
check('unsafe command rejected', /Undefined control sequence \\href/.test(await page.textContent('[data-testid=eq-error]')));
await page.selectOption('[data-testid=eq-template]', 'divider');
check('template fills the input (editable)', (await page.inputValue('[data-testid=eq-latex]')) === 'V_{out}=V_{in}\\frac{R_2}{R_1+R_2}' && !(await page.isDisabled('[data-testid=eq-ok]')));
check('live preview shows the fraction', (await page.locator('[data-testid=eq-preview] svg rect').count()) >= 1);
// Insertion at the caret.
await page.focus('[data-testid=eq-latex]');
await page.keyboard.press('End');
await page.click('[data-testid=eq-snippet-pm]');
await page.keyboard.type('x');
check('insertion button adds at the caret; typing continues there', (await page.inputValue('[data-testid=eq-latex]')).endsWith('\\pm x'));
await page.selectOption('[data-testid=eq-greek]', '\\Omega ');
check('Greek letter inserted', (await page.inputValue('[data-testid=eq-latex]')).endsWith('\\pm x\\Omega '));
await page.selectOption('[data-testid=eq-template]', 'divider');
const pastBefore = (await state()).past;
await page.click('[data-testid=eq-ok]');
check('Insert: the equation follows the cursor', (await state()).tool === 'move');
await move(330, -60);
await clickAt(330, -60);
let list = await eqs();
check('equation placed with its LaTeX source', list.length === 1 && list[0].equation.latex === 'V_{out}=V_{in}\\frac{R_2}{R_1+R_2}' && Math.abs(centre(list[0])[0] - 330) < 11, canon(centre(list[0])));
check('placing is one undo step', (await state()).past === pastBefore + 1);
check('equations create no connections: wires unchanged, no extra junction dots', canon((await state()).doc.wires) === wiresBefore);
const e1 = list[0];

// ── 4–5. Edit with E: size and colour ──
await key('Escape');
await move(...centre(e1));
await key('e');
await page.waitForSelector('[data-testid=eq-latex]');
check('E opens the equation editor with the source', (await page.inputValue('[data-testid=eq-latex]')) === e1.equation.latex);
await page.fill('[data-testid=eq-size]', '28');
await page.click('[data-testid=eq-colors] [data-color="#e53935"]');
const pastEdit = (await state()).past;
await page.click('[data-testid=eq-ok]');
let e1b = (await eqs())[0];
check('size 28 and red applied; centre kept; one undo step', Math.abs((e1b.w / e1b.equation.vb.w) * 1000 - 28) < 0.01 && e1b.equation.color === '#e53935' && Math.abs(centre(e1b)[0] - centre(e1)[0]) < 0.01 && (await state()).past === pastEdit + 1);
const html1 = await page.$eval(`[data-testid=canvas] g[data-id="${e1.id}"]`, (e) => e.outerHTML);
check('canvas draws vector paths in red', html1.includes('color="#e53935"') && (html1.match(/<path/g) ?? []).length > 10);
await key('Control+z');
check('undo restores size and colour', canon((await eqs())[0]) === canon(e1));
await key('Control+y');
check('redo re-applies them', canon((await eqs())[0]) === canon(e1b));

// Resize with a corner handle: proportions kept.
await key('Escape');
await clickAt(...centre(e1b));
const br = [e1b.x + e1b.w, e1b.y + e1b.h];
await drag(br, [br[0] + 40, br[1] + 40]);
let e1c = (await eqs())[0];
check('corner handle resizes, keeping proportions', e1c.w > e1b.w + 10 && Math.abs(e1c.w / e1c.h - e1b.w / e1b.h) < 1e-6, `${e1b.w.toFixed(1)} → ${e1c.w.toFixed(1)}`);
await key('Control+z');
e1c = (await eqs())[0];

// Rotate (R) and move (M).
await key('Escape');
await move(...centre(e1c));
await key('r');
check('R rotates the equation', (await eqs())[0].rotation === 270);
await key('Control+z');
await move(...centre(e1c));
await key('m');
await move(centre(e1c)[0], centre(e1c)[1] - 40);
await clickAt(centre(e1c)[0], centre(e1c)[1] - 40);
const e1d = (await eqs())[0];
check('M moves the equation', Math.abs(e1d.y - (e1c.y - 40)) < 11 && e1d.w === e1c.w);

// ── 6. Duplicate, then a numerical example ──
await key('Escape');
await move(...centre(e1d));
await key('Control+d');
await move(330, 70);
await clickAt(330, 70);
list = await eqs();
check('Ctrl+D duplicates the equation', list.length === 2 && list[1].id !== list[0].id && canon(list[1].equation) === canon(list[0].equation));
const e2 = list[1];
await key('Escape');
await clickAt(...centre(e2), { button: 'right' });
await page.waitForSelector('[data-testid=menu-edit]');
await page.click('[data-testid=menu-edit]');
await page.waitForSelector('[data-testid=eq-latex]');
check('right-click → Edit opens the equation editor', (await state()).dialog === 'equation');
const example = 'V_{out}=5\\,\\text{V}\\times\\frac{10\\,\\text{k}\\Omega}{10\\,\\text{k}\\Omega+10\\,\\text{k}\\Omega}=2.5\\,\\text{V}';
await page.fill('[data-testid=eq-latex]', example);
await page.fill('[data-testid=eq-size]', '18');
await page.click('[data-testid=eq-colors] [data-color="#1e88e5"]');
await page.click('[data-testid=eq-ok]');
list = await eqs();
check('numerical example on the duplicate; original unchanged', list[1].equation.latex === example && list[1].equation.color === '#1e88e5' && canon(list[0]) === canon(e1d));

// Copy / paste, delete, stacking.
await key('Escape');
await move(...centre(list[1]));
await key('Control+c');
await move(330, 200);
await key('Control+v');
await clickAt(330, 200);
check('copy / paste adds a third equation', (await eqs()).length === 3);
await key('Delete');
check('Delete removes the pasted equation', (await eqs()).length === 2);
await key('Escape');
await clickAt(...centre(list[1]), { button: 'right' });
await page.waitForSelector('[data-testid=menu-layer]');
await page.hover('[data-testid=menu-layer]'); // Layer Order submenu (v0.9.2)
await page.click('[data-testid=stack-back]');
check('stacking: send behind the circuit', (await eqs()).find((s) => s.id === list[1].id).layer === 'back');
await key('Control+z');
check('stacking undone', (await eqs()).find((s) => s.id === list[1].id).layer === 'front');
await key('Escape');
await page.mouse.move(box.x + 5, box.y + 5);

// Autosave / session recovery.
const before = await state();
await page.waitForTimeout(900);
await page.reload();
await page.waitForFunction(() => window.__schematic.getState().doc.shapes.length > 0);
let after = await state();
check('autosave restores the equations', canon(after.doc.shapes) === canon(before.doc.shapes));

// ── 7. Save and reopen ──
const [saveDl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
const savedPath = path.join(OUT, 'divider.schematic.json');
await saveDl.saveAs(savedPath);
const saved = JSON.parse(fs.readFileSync(savedPath, 'utf8'));
check('saved file stores the LaTeX source, colour and geometry', saved.shapes.filter((s) => s.type === 'equation').every((s) => s.equation.latex && s.equation.color && s.equation.svg.includes('<path')));
await page.evaluate(() => window.__schematic.getState().loadDocument({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }));
const [fc] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
await fc.setFiles(savedPath);
await page.waitForFunction(() => window.__schematic.getState().doc.shapes.length > 0);
after = await state();
check('reopened project equals the saved one', canon(after.doc.shapes) === canon(before.doc.shapes) && canon(after.doc.components) === canon(before.doc.components));
await move(...centre(after.doc.shapes[1]));
await key('e');
await page.waitForSelector('[data-testid=eq-latex]');
check('reopened equation is still editable from its source', (await page.inputValue('[data-testid=eq-latex]')) === example);
await page.click('[data-testid=eq-cancel]');
check('Cancel changes nothing', canon((await state()).doc.shapes) === canon(after.doc.shapes));
await page.mouse.move(box.x + 5, box.y + 5);
await key('Home');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/editor.png` });

// ── 8. Export ──
await key('Control+e');
await page.waitForSelector('[data-testid=export-go]');
await page.click('button:text-is("SVG")');
let [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
await dl.saveAs(`${OUT}/divider.svg`);
const svg = fs.readFileSync(`${OUT}/divider.svg`, 'utf8');
check('SVG export: equation geometry in its colours', svg.includes('color="#e53935" fill="currentColor"') && svg.includes('color="#1e88e5" fill="currentColor"') && (svg.match(/<path /g) ?? []).length > 40);
check('SVG export: standalone (no scripts, MathJax, fonts, remote assets or editor ids)', !/<script|mathjax|@font-face|<text[^>]*font-family="[^"]*MJX|data-id/i.test(svg) && !/href="(?!#|data:image)/.test(svg));
const vb = /viewBox="([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)"/.exec(svg).slice(1).map(Number);
const right = Math.max(...after.doc.shapes.map((s) => s.x + s.w));
check('export bounds include the equations', vb[0] + vb[2] >= right, `${vb[0] + vb[2]} ≥ ${right.toFixed(1)}`);
await key('Control+e');
await page.waitForSelector('[data-testid=export-go]');
await page.click('button:text-is("PNG")');
[dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
await dl.saveAs(`${OUT}/divider.png`);
const png = fs.readFileSync(`${OUT}/divider.png`);
check('PNG export written', png.length > 10000 && png.subarray(1, 4).toString() === 'PNG', `${png.length} bytes`);

// ── 9. Render the exported SVG on its own (no app, no JavaScript) for inspection ──
const view = await browser.newPage({ viewport: { width: 1400, height: 900 }, javaScriptEnabled: false });
await view.goto('file:///' + path.resolve(`${OUT}/divider.svg`).replace(/\\/g, '/'));
await view.screenshot({ path: `${OUT}/divider-svg-standalone.png` });

check('no page errors', errors.length === 0, errors.join(' | '));
fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
await browser.close();
process.exit(failed ? 1 : 0);
