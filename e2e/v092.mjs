// EIM Schematic Lite v0.9.2 checks: EIM Library reorganisation (Instruments / Development Boards /
// Circuit Modules), the three circuit modules, the new MEGO / VEGO / Zoolark artwork
// (Microsoft Edge via playwright-core). Optional and self-contained, like the other scripts here.
//   node v092.mjs <app url> <output folder>
// Places every module from the sidebar, wires a terminal of each, edits size / opacity / labels /
// rotation, seats MEGO and MEGO Dual on the 400- and 830-hole boards, steps VEGO through its five
// modes and Zoolark through both, and exports (full and region, PNG and SVG). Screenshots of each
// product are written to the output folder for visual review.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output-v092';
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
page.on('request', (r) => requests.push(r.url()));
page.on('dialog', (d) => d.accept());

const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};
const state = () =>
  page.evaluate(() => {
    const s = window.__schematic.getState();
    return { doc: s.doc, dialog: s.dialog, tool: s.tool, view: s.view, past: s.past.length, selection: s.selection };
  });
const key = (k) => page.keyboard.press(k);
const sleep = (ms) => page.waitForTimeout(ms);

await page.goto(BASE);
await page.waitForFunction(() => Object.values(window.__schematic.getState().officialLibrary).some((s) => s.library === 'eim'));
await sleep(400);
const box = await page.locator('[data-testid=canvas]').boundingBox();
const setView = (v) => page.evaluate((v) => window.__schematic.getState().setView(v), v);
const scr = async (x, y) => {
  const v = (await state()).view;
  return { x: box.x + v.offsetX + x * v.zoom, y: box.y + v.offsetY + y * v.zoom };
};
const move = async (x, y) => {
  const p = await scr(x, y);
  await page.mouse.move(p.x, p.y, { steps: 4 });
};
const clickAt = async (x, y) => {
  const p = await scr(x, y);
  await page.mouse.click(p.x, p.y);
};
const look = (x, y, zoom) => setView({ zoom, offsetX: box.width / 2 - x * zoom, offsetY: box.height / 2 - y * zoom });
const comp = (doc, id) => doc.components.find((c) => c.id === id);
const lastComp = (doc) => doc.components[doc.components.length - 1];
const pinsOf = (id) =>
  page.evaluate((id) => {
    const s = window.__schematic.getState();
    const c = s.doc.components.find((k) => k.id === id);
    const sym = s.getSym(c.symbolId);
    return sym.pins.map((p) => {
      let x = p.x * (c.scale ?? 1);
      const y0 = p.y * (c.scale ?? 1);
      if (c.mirror) x = -x;
      const rot = { 0: [x, y0], 90: [y0, -x], 180: [-x, -y0], 270: [-y0, x] }[c.rotation];
      return { id: p.id, x: rot[0] + c.x + 0, y: rot[1] + c.y + 0 };
    });
  }, id);
const pk = (p) => `${Math.round(p.x * 100) / 100},${Math.round(p.y * 100) / 100}`;
const holeIdsOf = async (partId, boardId) => {
  const holes = new Map((await pinsOf(boardId)).map((h) => [pk(h), h.id]));
  return (await pinsOf(partId)).map((p) => holes.get(pk(p)) ?? '-').join(',');
};
const compHtml = (id) => page.evaluate((id) => document.querySelector(`[data-testid=canvas] [data-id="${id}"]`)?.outerHTML ?? '', id);
const shot = (id, name) => page.locator(`[data-testid=canvas] [data-id="${id}"]`).screenshot({ path: path.join(OUT, name) });
const place = async (symbolId, x, y, rotations = 0) => {
  await page.click(`[data-testid="sym-${symbolId}"]`);
  for (let i = 0; i < rotations; i++) await key('r');
  await move(x + 3, y + 2);
  await move(x, y);
  const preview = await page.locator('[data-testid=seat-preview]').count();
  await clickAt(x, y);
  await key('Escape');
  return preview;
};
/** Wire ends exactly on each pin of a component: "id:count". */
const wiredPins = async (id) => {
  const d = (await state()).doc;
  const near = (a, b) => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01;
  return (await pinsOf(id)).map((p) => `${p.id}:${d.wires.filter((w) => near(w.a, p) || near(w.b, p)).length}`);
};
const wire = async (from, ...pts) => {
  await move(from.x, from.y);
  await key('w');
  await clickAt(from.x, from.y);
  for (const p of pts) await clickAt(p.x, p.y);
  await key('Escape');
  await key('Escape');
};
const openProps = async (x, y) => {
  await move(x, y);
  await key('e');
  await page.waitForSelector('[data-testid=props-ok]');
};

// ════════════ Library organisation ════════════
const catIds = (cat) => page.locator(`[data-testid="eimcat-${cat}"] [data-testid^="sym-eim-"]`).evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute('data-testid').slice(4)))].sort());
const cats = await page.locator('[data-testid^="eimcat-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').slice(7)));
check('EIM Library categories: Instruments, Development Boards, Circuit Modules', ['Instruments', 'Development Boards', 'Circuit Modules'].every((c) => cats.includes(c)) && cats.length === 3, cats.join(' | '));
check('Instruments: MEGO, VEGO, Zoolark', (await catIds('Instruments')).join() === 'eim-mego,eim-vego,eim-zoolark', (await catIds('Instruments')).join());
check('Development Boards: STEPico / STEPFPGA unchanged', (await catIds('Development Boards')).join() === 'eim-stepfpga-block,eim-stepfpga-board,eim-stepico-block,eim-stepico-board', (await catIds('Development Boards')).join());
check('Circuit Modules: MEGO Dual, R2R DAC, Rotary Encoder, Speaker', (await catIds('Circuit Modules')).join() === 'eim-mego-dual,eim-r2r-dac,eim-rotary-encoder,eim-speaker-module', (await catIds('Circuit Modules')).join());
for (const [q, id] of [['DAC', 'eim-r2r-dac'], ['encoder', 'eim-rotary-encoder'], ['speaker', 'eim-speaker-module']]) {
  await page.fill('[data-testid=sidebar-search]', q);
  check(`sidebar search "${q}" finds ${id}`, (await page.locator(`[data-testid=search-results] [data-testid="sym-${id}"]`).count()) === 1);
}
await page.fill('[data-testid=sidebar-search]', '');

// ════════════ Circuit modules ════════════
const MODULES = [
  { id: 'eim-r2r-dac', x: -400, y: -450, n: 14, from: 'aout', to: (p) => [{ x: p.x, y: p.y - 40 }] },
  { id: 'eim-rotary-encoder', x: 0, y: -450, n: 7, from: '3v3', to: (p) => [{ x: -130, y: p.y }] },
  { id: 'eim-speaker-module', x: 400, y: -450, n: 4, from: 'vcc', to: (p) => [{ x: p.x, y: p.y + 40 }] },
];
const placedModules = {};
await look(0, -450, 1);
for (const m of MODULES) {
  await place(m.id, m.x, m.y);
  const c = lastComp((await state()).doc);
  placedModules[m.id] = c.id;
  const ps = await pinsOf(c.id);
  check(`${m.id}: placed from the sidebar with ${m.n} terminals`, c.symbolId === m.id && ps.length === m.n && new Set(ps.map((p) => p.id)).size === m.n && new Set(ps.map(pk)).size === m.n, `${ps.length}`);
  // Terminal dots live in the symbol's shared terminals definition, drawn once per instance.
  const dots = await page.evaluate((id) => document.querySelectorAll(`[data-testid=canvas] [id$="${id}--terminals"] circle`).length, m.id);
  const html = await compHtml(c.id);
  check(`${m.id}: one dot per terminal, drawn for the instance`, dots === m.n && html.includes(`${m.id}--terminals"`), `${dots}`);
}
// Wire one terminal of each (two are off the grid: the DAC AOUT header and the encoder 3V3).
await look(0, -450, 1.4);
for (const m of MODULES) {
  const id = placedModules[m.id];
  const p = (await pinsOf(id)).find((q) => q.id === m.from);
  await wire(p, ...m.to(p));
  check(`${m.id}: a wire starts exactly on terminal ${m.from}`, (await wiredPins(id)).includes(`${m.from}:1`), (await wiredPins(id)).filter((s) => !s.endsWith(':0')).join(' '));
}
await look(0, -450, 0.9);
await page.screenshot({ path: path.join(OUT, '01-modules.png') });
for (const m of MODULES) {
  await look(m.x, m.y, 2);
  await shot(placedModules[m.id], `module-${m.id.slice(4)}.png`);
}

// Properties: size, opacity, product label; no instrument fields for a module.
const dac = placedModules['eim-r2r-dac'];
await look(0, -450, 1.4);
await openProps(-400, -470);
check('module Properties: no instrument fields', (await page.locator('[data-testid^="inst-"]').count()) === 0);
check('module Properties: size and opacity controls', (await page.isVisible('[data-testid=props-size]')) && (await page.isVisible('[data-testid=props-opacity]')));
await page.fill('[data-testid=props-size]', '150');
await page.fill('[data-testid=props-opacity]', '40');
await page.check('[data-testid=props-show-product]');
await page.fill('[data-testid=props-ref]', 'DAC1');
await page.click('[data-testid=props-ok]');
let st = await state();
let c = comp(st.doc, dac);
let html = await compHtml(dac);
check('module size 150 %: stored scale, wire still on AOUT', c.scale === 1.5 && (await wiredPins(dac)).includes('aout:1'), `${c.scale} ${(await wiredPins(dac)).filter((s) => !s.endsWith(':0'))}`);
check('module opacity 40 %: artwork faded, terminals at full opacity', c.config?.opacity === 40 && /<g opacity="0.4">[^]*sym-eim-r2r-dac"/.test(html) && html.includes('sym-eim-r2r-dac--terminals') && html.indexOf('sym-eim-r2r-dac--terminals') > html.indexOf('</g>', html.indexOf('<g opacity="0.4">')));
check('module ref label and product label shown', html.includes('>DAC1<') && html.includes('>10-bit R2R DAC<'), '');
const dacPins = await pinsOf(dac);
await move(-400, -470);
await key('r');
st = await state();
c = comp(st.doc, dac);
// (R turns the part only; wires stay where they are, as for every part.)
check('R rotates a module about its terminals', c.rotation === 90 && (await pinsOf(dac)).every((p, i) => pk(p) !== pk(dacPins[i])), `${c.rotation}`);
await key('Control+z');
await key('Control+z');
st = await state();
c = comp(st.doc, dac);
check('undo restores rotation and the Properties edit', c.rotation === 0 && JSON.stringify(await pinsOf(dac)) !== JSON.stringify(dacPins) && (c.scale ?? 1) === 1 && !c.config?.opacity && (await wiredPins(dac)).includes('aout:1'));

// ════════════ MEGO and MEGO Dual on both breadboards ════════════
await look(0, 0, 1);
await place('bb-half-400', 0, 0);
const half = lastComp((await state()).doc).id;
await look(0, 450, 1);
await place('bb-full-830', 0, 450);
const full = lastComp((await state()).doc).id;
const BOARDS = [
  { name: 'half', id: half, y: 0, col: 2, rail: -130 },
  { name: 'full', id: full, y: 450, col: 3, rail: -290 },
];
const seated = {};
for (const b of BOARDS) {
  await look(b.rail, b.y, 1.3);
  const preview = await place('eim-mego', b.rail - 100, b.y, 1);
  st = await state();
  const mego = lastComp(st.doc);
  const ids = await holeIdsOf(mego.id, b.id);
  const want = `TP${b.col},TN${b.col},BP${b.col},BN${b.col}`;
  check(`MEGO on the ${b.name} board (turned 90°): seat preview, red on + rails and black on − rails`, preview === 4 && mego.rotation === 90 && ids === want && mego.mount?.board === b.id && mego.mount?.hole === `TP${b.col}`, `${preview} ${ids} ${JSON.stringify(mego.mount)}`);
  await page.screenshot({ path: path.join(OUT, `02-mego-${b.name}-board.png`) });
  await key('Control+z');
  await place('eim-mego-dual', b.rail - 60, b.y, 1);
  st = await state();
  const dual = lastComp(st.doc);
  const dids = await holeIdsOf(dual.id, b.id);
  // (MEGO Dual lines up with the rails but is not a mountable part: no seat / mount, as in v0.9.1.)
  check(`MEGO Dual on the ${b.name} board (turned 90°): VCC+ / GND / GND / VCC− on BP / BN / TP / TN`, dual.symbolId === 'eim-mego-dual' && dual.rotation === 90 && dids === `BP${b.col},BN${b.col},TP${b.col},TN${b.col}`, dids);
  await page.screenshot({ path: path.join(OUT, `03-mego-dual-${b.name}-board.png`) });
  await key('Control+z');
  await place('eim-mego', b.rail - 100, b.y, 1);
  seated[b.name] = lastComp((await state()).doc).id;
}
st = await state();
check('both MEGOs stay seated', BOARDS.every((b) => comp(st.doc, seated[b.name])?.mount?.board === b.id));
// Moving the board carries the seated MEGO with it.
const megoHalf = comp(st.doc, seated.half);
await look(0, 0, 1);
await move(60, 30);
await key('g');
await move(70, 30);
await clickAt(80, 30);
st = await state();
check('moving the half board carries the seated MEGO', comp(st.doc, seated.half).x === megoHalf.x + 20 && comp(st.doc, seated.half).mount?.board === half, `${comp(st.doc, seated.half).x}`);
await key('Control+z');

// ════════════ VEGO: five modes ════════════
await look(900, 0, 2);
await place('eim-vego', 900, 0);
const vego = lastComp((await state()).doc).id;
const vPins = JSON.stringify(await pinsOf(vego));
check('VEGO keeps three terminals: left / center / right', (await pinsOf(vego)).map((p) => p.id).join() === 'left-terminal,center-terminal,right-terminal');
const READINGS = { V: ['5.00', 'v'], mA: ['35.2', 'ma'], A: ['1.25', 'a'], 'Ω': ['470', 'ohm'], '°C': ['24.5', 'temp'] };
for (const [mode, [reading, layer]] of Object.entries(READINGS)) {
  await openProps(900, -40);
  await page.click(`[data-testid="inst-measure-${mode}"]`);
  await page.check('[data-testid=inst-show-reading]');
  await page.fill('[data-testid=inst-reading]', reading);
  await page.click('[data-testid=props-ok]');
  st = await state();
  html = await compHtml(vego);
  const cfg = comp(st.doc, vego).config;
  check(`VEGO ${mode}: selector layer, unit and example reading ${reading}`, cfg.measurementMode === mode && cfg.displayReading === reading && html.includes(`__${layer}"`) && html.includes(`>${mode}<`) && html.includes('<polygon'), `${cfg.measurementMode} ${cfg.displayReading}`);
  check(`VEGO ${mode}: same size and terminals`, JSON.stringify(await pinsOf(vego)) === vPins);
  await shot(vego, `vego-${layer}.png`);
}
await openProps(900, -40);
await page.uncheck('[data-testid=inst-show-reading]');
await page.click('[data-testid=props-ok]');
html = await compHtml(vego);
check('VEGO reading hidden: unit and selector position stay', html.includes('>°C<') && html.includes('__temp"') && !html.includes('<polygon'));
await shot(vego, 'vego-temp-no-reading.png');

// ════════════ Zoolark: both modes ════════════
await look(900, 450, 1.6);
await place('eim-zoolark', 900, 450);
const zoo = lastComp((await state()).doc).id;
const zPins = await pinsOf(zoo);
check('Zoolark: 12 header terminals with separate GND ids', zPins.length === 12 && new Set(zPins.map((p) => p.id)).size === 12 && ['gnd', 'gnd-dc', 'gnd-ch1', 'gnd-ch2', 'wav', 'ch1', 'ch2'].every((id) => zPins.some((p) => p.id === id)));
html = await compHtml(zoo);
check('Zoolark default: Function Generator screen', html.includes('__function-generator"'));
await shot(zoo, 'zoolark-fg.png');
await openProps(860, 430);
await page.click('[data-testid=inst-mode-oscilloscope]');
await page.click('[data-testid=props-ok]');
html = await compHtml(zoo);
check('Zoolark Oscilloscope: screen switched, enclosure and terminals unchanged', html.includes('__oscilloscope"') && !html.includes('__function-generator"') && JSON.stringify(await pinsOf(zoo)) === JSON.stringify(zPins));
await shot(zoo, 'zoolark-osc.png');

// ════════════ Export ════════════
const svgChecks = (svg, label) => {
  const ids = [...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const dups = ids.filter((id, i) => ids.indexOf(id) !== i);
  check(`${label}: no duplicate ids`, dups.length === 0, [...new Set(dups)].slice(0, 5).join(' '));
  check(`${label}: self-contained (no editor ids, scripts or remote assets)`, !/data-id|<script|pin-tip/.test(svg) && !/href="(?!#|data:image)/.test(svg));
};
await key('Escape');
await key('Control+e');
await page.waitForSelector('[data-testid=export-go]');
await page.click('button:text-is("SVG")');
let [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
await dl.saveAs(path.join(OUT, 'v092.svg'));
let svg = fs.readFileSync(path.join(OUT, 'v092.svg'), 'utf8');
check('full SVG: modules, MEGO, VEGO, Zoolark', ['sym-eim-r2r-dac', 'sym-eim-rotary-encoder', 'sym-eim-speaker-module', 'sym-eim-mego', 'sym-eim-vego', 'sym-eim-zoolark', '__oscilloscope'].every((s) => svg.includes(s)));
svgChecks(svg, 'full SVG');
await key('Control+e');
await page.waitForSelector('[data-testid=export-go]');
await page.click('button:text-is("PNG")');
[dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
await dl.saveAs(path.join(OUT, 'v092.png'));
let png = fs.readFileSync(path.join(OUT, 'v092.png'));
check('full PNG written', png.length > 50000 && png.subarray(1, 4).toString() === 'PNG', `${png.length} bytes`);

// Region around the three modules only.
await look(0, -450, 0.8);
await key('Control+e');
await page.waitForSelector('[data-testid=export-area-region]');
await page.click('[data-testid=export-area-region]');
if ((await state()).tool.kind !== 'region') await page.click('[data-testid=export-region-change]');
{
  const p = await scr(-560, -580);
  const q = await scr(520, -300);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(q.x, q.y, { steps: 8 });
  await page.mouse.up();
}
await key('Enter');
await page.waitForSelector('[data-testid=export-region-info]');
await page.click('button:text-is("SVG")');
[dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
await dl.saveAs(path.join(OUT, 'v092-region.svg'));
svg = fs.readFileSync(path.join(OUT, 'v092-region.svg'), 'utf8');
check('region SVG: clipped to the region, holds the modules and drops what is outside', svg.includes('id="eim-export-region"') && ['sym-eim-r2r-dac', 'sym-eim-rotary-encoder', 'sym-eim-speaker-module'].every((s) => svg.includes(s)) && !svg.includes('sym-eim-zoolark') && !svg.includes('sym-eim-vego'));
svgChecks(svg, 'region SVG');
await key('Control+e');
await page.waitForSelector('[data-testid=export-area-region]');
await page.click('[data-testid=export-area-region]');
await page.waitForSelector('[data-testid=export-region-info]');
await page.click('button:text-is("PNG")');
[dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
await dl.saveAs(path.join(OUT, 'v092-region.png'));
png = fs.readFileSync(path.join(OUT, 'v092-region.png'));
check('region PNG written', png.length > 20000 && png.subarray(1, 4).toString() === 'PNG', `${png.length} bytes`);

check('no page errors', errors.length === 0, errors.join(' | '));
check('no remote requests', requests.every((u) => u.startsWith(new URL(BASE).origin) || u.startsWith('data:') || u.startsWith('blob:')), requests.filter((u) => !u.startsWith(new URL(BASE).origin)).slice(0, 3).join(' '));
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
await browser.close();
process.exit(failed ? 1 : 0);
