// V2.1.10 Auto connector ends for jumper wires drawn in the editor (W), with the mouse.
// For each connection type (breadboard ↔ breadboard, VEGO ↔ breadboard, Zoolark ↔ breadboard),
// both drawing directions and both orthogonal and free-curve routing, the connectors at each
// physical endpoint must be the same. Also: Connectors = None, a manual choice in the wire dialog
// (kept after moving the end), reconnection by dragging the instrument, undo / redo, save / open,
// MEGO untouched, and screenshots next to a bundled example for visual comparison.
// usage: node e2e/auto-connectors.mjs <base url> <out dir>
import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const BASE = process.argv[2] ?? 'http://localhost:4173/EIM-Schematic-Lite/';
const OUT = process.argv[3] ?? 'e2e-out/auto-connectors';
fs.mkdirSync(OUT, { recursive: true });
let pass = 0;
let fail = 0;
const check = (name, ok, extra = '') => {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
};

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
await ctx.addInitScript(() => {
  // Save as a download (no native file picker in automation).
  delete window.showSaveFilePicker;
  delete window.showOpenFilePicker;
  if (!sessionStorage.getItem('ac-test')) {
    localStorage.clear();
    sessionStorage.setItem('ac-test', '1');
  }
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
// "Discard unsaved changes?" before Open: yes.
page.on('dialog', (d) => d.accept());
await page.goto(BASE);
await page.waitForFunction(() => Object.values(window.__schematic?.getState().officialLibrary ?? {}).some((s) => s.library === 'eim'), null, { timeout: 30000 });
await page.waitForTimeout(800);

const key = (k) => page.keyboard.press(k);
const sleep = (ms) => page.waitForTimeout(ms);
const box = await page.locator('[data-testid=canvas]').boundingBox();
const view = () => page.evaluate(() => window.__schematic.getState().view);
const scr = async (p) => {
  const v = await view();
  return { x: box.x + v.offsetX + p.x * v.zoom, y: box.y + v.offsetY + p.y * v.zoom };
};
const moveTo = async (p) => {
  const s = await scr(p);
  await page.mouse.move(s.x + 4, s.y + 3, { steps: 3 });
  await page.mouse.move(s.x, s.y, { steps: 3 });
};
/** W starts a wire at the cursor (KiCad style): point at the start, press W, click the end. */
const draw = async (p, q) => {
  await moveTo(p);
  await key('w');
  await clickAt(q);
  await sleep(150);
  await key('Escape');
};
const clickAt = async (p) => {
  const s = await scr(p);
  await page.mouse.move(s.x + 4, s.y + 3, { steps: 3 });
  await page.mouse.move(s.x, s.y, { steps: 3 });
  await page.mouse.click(s.x, s.y);
};
const wires = () => page.evaluate(() => window.__schematic.getState().doc.wires);

// Bench: half breadboard at the origin, VEGO above, Zoolark left, MEGO bottom right (not seated).
const ids = await page.evaluate(() => {
  const s = window.__schematic.getState();
  const lib = Object.values(s.officialLibrary);
  const by = (t) => lib.find((x) => x.instrument?.type === t && !x.id.includes('--')).id;
  const comp = (id, symbolId, x, y, ref) => ({ id, symbolId, name: symbolId, ref, value: '', x, y, rotation: 0, mirror: false, showRef: true, showValue: false });
  const doc = {
    components: [comp('bb', 'bb-half-400', 0, 0, 'BB1'), comp('vego', by('vego'), 120, -330, 'U1'), comp('zl', by('zoolark'), -560, -60, 'U2'), comp('mego', by('mego'), 400, 150, 'U3')],
    wires: [],
    junctions: [],
    texts: [],
    shapes: [],
    symbols: {},
  };
  s.commit(doc);
  return { vego: by('vego'), zoolark: by('zoolark'), mego: by('mego') };
});
const pin = (cid, pid) =>
  page.evaluate(
    ([cid, pid]) => {
      const s = window.__schematic.getState();
      const c = s.doc.components.find((x) => x.id === cid);
      const p = s.getSym(c.symbolId).pins.find((x) => x.id === pid);
      return { x: c.x + p.x, y: c.y + p.y };
    },
    [cid, pid],
  );
await page.evaluate(() => {
  const s = window.__schematic.getState();
  s.setView({ zoom: 1, offsetX: 760, offsetY: 520 });
});
await sleep(200);
const prefs = () => page.evaluate(() => ({ wireType: window.__schematic.getState().wireType, ends: window.__schematic.getState().jumperEnds }));
check('defaults: wire type Auto, connectors Auto', JSON.stringify(await prefs()) === JSON.stringify({ wireType: 'auto', ends: 'auto' }), JSON.stringify(await prefs()));

// The toolbar menu offers the setting.
await page.click('[data-testid=wire-color-btn]');
check('New wire style menu shows Connectors Auto / None', (await page.locator('[data-testid=jumper-ends-auto]').count()) === 1 && (await page.locator('[data-testid=jumper-ends-none]').count()) === 1);
await page.screenshot({ path: path.join(OUT, 'menu.png'), clip: { x: 0, y: 0, width: 900, height: 700 } });
await key('Escape');

/** Connector at the free end of the drawn jumper at world point p. */
const capAt = (ws, p) => {
  const k = (q) => `${Math.round(q.x * 100)},${Math.round(q.y * 100)}`;
  const at = ws.filter((w) => w.style === 'jumper' && (k(w.a) === k(p) || k(w.b) === k(p)));
  if (at.length !== 1) return `?${at.length}`;
  const w = at[0];
  return (k(w.a) === k(p) ? w.capA : w.capB) ?? 'none';
};
const clearWires = () => page.evaluate(() => window.__schematic.getState().commit({ ...window.__schematic.getState().doc, wires: [] }));
const setRoute = (r) => page.evaluate((r) => window.__schematic.getState().setJumperRoute(r), r);
const drawWire = async (p, q) => {
  await clearWires();
  await draw(p, q);
  await key('Escape');
  return wires();
};

const h1 = await pin('bb', 'A5');
const h2 = await pin('bb', 'J20');
const cases = [
  ['breadboard ↔ breadboard', h1, h2, 'male', 'male'],
  ['VEGO V/Ω ↔ breadboard', await pin('vego', 'right-terminal'), h1, 'female', 'clip'],
  ['VEGO COM ↔ breadboard', await pin('vego', 'center-terminal'), h2, 'female', 'clip'],
  ['Zoolark CH1 ↔ breadboard', await pin('zl', 'ch1'), h1, 'female', 'male'],
  ['Zoolark WAV ↔ breadboard', await pin('zl', 'wav'), h2, 'female', 'male'],
];
for (const route of ['curve', 'orthogonal']) {
  await setRoute(route);
  for (const [name, x, y, cx, cy] of cases) {
    const f = await drawWire(x, y);
    const b = await drawWire(y, x);
    const got = [capAt(f, x), capAt(f, y), capAt(b, x), capAt(b, y)];
    const jumper = f.length > 0 && f.every((w) => w.style === 'jumper' && w.autoEnds) && b.every((w) => w.style === 'jumper' && w.autoEnds);
    check(`${name} (${route}): ${cx} / ${cy} drawn either way`, jumper && got.join() === [cx, cy, cx, cy].join(), got.join(' '));
  }
}

// Screenshot: one of each, next to the example.
await setRoute('curve');
await clearWires();
// One hole per wire (a hole holds one wire): breadboard ↔ breadboard, VEGO V/Ω, VEGO COM, Zoolark CH1.
const shots = [
  [await pin('bb', 'A3'), await pin('bb', 'F8')],
  [await pin('bb', 'A12'), cases[1][1]],
  [await pin('bb', 'A16'), cases[2][1]],
  [await pin('bb', 'A20'), cases[3][1]],
];
for (const [hole, end] of shots) await draw(hole, end);
await page.mouse.move(box.x + 5, box.y + box.height - 5);
await page.screenshot({ path: path.join(OUT, 'drawn-auto.png'), clip: { x: box.x, y: box.y, width: box.width, height: box.height } });
// Close-ups of each end at 3× (compare with the example leads).
const closeUp = async (name, p) => {
  await page.evaluate((p) => window.__schematic.getState().setView({ zoom: 3, offsetX: 640 - p.x * 3, offsetY: 450 - p.y * 3 }), p);
  await sleep(250);
  await page.screenshot({ path: path.join(OUT, `close-${name}.png`), clip: { x: box.x + 640 - 220, y: box.y + 450 - 160, width: 440, height: 320 } });
};
await closeUp('vego-end', cases[1][1]);
await closeUp('zoolark-end', cases[3][1]);
await closeUp('hole-ends', await pin('bb', 'A12'));
await closeUp('hole-bb', await pin('bb', 'A3'));
await page.evaluate(() => window.__schematic.getState().setView({ zoom: 1, offsetX: 760, offsetY: 520 }));
await sleep(200);

// MEGO: no automatic connectors at either end (its behaviour is unchanged).
const m = await pin('mego', 'terminal-1');
const mw = await drawWire(h1, m);
check('MEGO ↔ breadboard: no automatic connectors', capAt(mw, h1) === 'none' && capAt(mw, m) === 'none', `${capAt(mw, h1)} ${capAt(mw, m)}`);

// Reconnection: dragging VEGO (G) keeps female / clip; moving the VEGO end onto Zoolark re-sets it.
const v = await pin('vego', 'right-terminal');
await drawWire(h1, v);
await page.evaluate(() => {
  const s = window.__schematic.getState();
  const d = s.doc;
  s.commit({ ...d, components: d.components.map((c) => (c.id === 'vego' ? { ...c, x: c.x + 40, y: c.y - 20, rotation: 90 } : c)), wires: d.wires.map((w) => w) });
});
check('instrument moved and rotated (wire end not on it now): its end has no connector', capAt(await wires(), v) === 'none' && capAt(await wires(), h1) === 'none');
await page.evaluate(() => window.__schematic.getState().undo());
check('undo restores female / clip', capAt(await wires(), v) === 'female' && capAt(await wires(), h1) === 'clip');
const z = await pin('zl', 'ch2');
await page.evaluate(
  ([v, z]) => {
    const s = window.__schematic.getState();
    const d = s.doc;
    const k = (q) => `${q.x},${q.y}`;
    s.commit({ ...d, wires: d.wires.map((w) => (k(w.b) === k(v) ? { ...w, b: z } : k(w.a) === k(v) ? { ...w, a: z } : w)) });
  },
  [v, z],
);
check('end moved from VEGO to Zoolark: female at Zoolark, male at the hole', capAt(await wires(), z) === 'female' && capAt(await wires(), h1) === 'male');
await page.evaluate(() => window.__schematic.getState().undo());
await page.evaluate(() => window.__schematic.getState().redo());
check('redo gives the same connectors', capAt(await wires(), z) === 'female' && capAt(await wires(), h1) === 'male');

// Manual choice in the wire dialog (E) is kept, also after reconnecting.
await drawWire(v, h2);
await page.evaluate(() => {
  const s = window.__schematic.getState();
  s.setSelection(s.doc.wires.map((w) => w.id));
});
await key('e');
await page.waitForSelector('[data-testid=wire-ends-auto]');
check('wire dialog says the connectors are Auto', /Auto/.test(await page.textContent('[data-testid=wire-ends-auto]')));
const startSel = page.locator('[data-testid=wire-start]');
const cur = await startSel.inputValue();
await startSel.selectOption(cur === 'bare' ? 'male' : 'bare');
check('choosing a connector: dialog says manual', /manual/.test(await page.textContent('[data-testid=wire-ends-auto]')));
await page.click('[data-testid=wire-color-apply]');
const manual = await wires();
const pick = cur === 'bare' ? 'male' : 'bare';
const manualCaps = [capAt(manual, v), capAt(manual, h2)];
check('manual connector applied and the run is no longer Auto', manualCaps.includes(pick) && !manual.some((w) => w.autoEnds), manualCaps.join(' '));
await page.evaluate(
  ([v, z]) => {
    const s = window.__schematic.getState();
    const d = s.doc;
    const k = (q) => `${q.x},${q.y}`;
    s.commit({ ...d, wires: d.wires.map((w) => (k(w.b) === k(v) ? { ...w, b: z } : k(w.a) === k(v) ? { ...w, a: z } : w)) });
  },
  [v, z],
);
const after = await wires();
check('manual connectors are kept after reconnecting', capAt(after, h2) === manualCaps[1], `${capAt(after, h2)} vs ${manualCaps[1]}`);

// Connectors = None: new jumpers have none, as before V2.1.10.
await page.click('[data-testid=wire-color-btn]');
await page.click('[data-testid=jumper-ends-none]');
await key('Escape');
const none = await drawWire(v, h1);
check('Connectors None: no connectors, no Auto flag', capAt(none, v) === 'none' && capAt(none, h1) === 'none' && !none.some((w) => w.autoEnds));
await page.click('[data-testid=wire-color-btn]');
await page.click('[data-testid=jumper-ends-auto]');
await key('Escape');

// Save / open keeps connectors and the Auto flag; the preference survives a reload.
const saved = await drawWire(await pin('zl', 'wav'), h2);
const [dl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
const file = path.join(OUT, 'auto.schematic.json');
await dl.saveAs(file);
await clearWires();
const [fc] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
await fc.setFiles(file);
await sleep(500);
const reopened = await wires();
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const strip = (ws) => JSON.stringify(sorted(ws.map(({ id, attach, ...w }) => w)));
check('save / open: identical wires (connectors and Auto flag)', strip(reopened) === strip(saved) && reopened.every((w) => w.autoEnds), strip(reopened) === strip(saved) ? '' : strip(saved) + ' vs ' + strip(reopened));
await page.click('[data-testid=wire-color-btn]');
await page.click('[data-testid=jumper-ends-none]');
await key('Escape');
await sleep(800);
await page.reload();
await page.waitForFunction(() => window.__schematic?.getState().officialLibrary, null, { timeout: 30000 });
await sleep(800);
check('Connectors preference restored after reload', (await prefs()).ends === 'none');
await page.evaluate(() => window.__schematic.getState().setJumperEnds('auto'));

// Visual reference: the bundled Zoolark low-pass breadboard example.
const ex = path.resolve('..', 'examples', 'v2', '33-zoolark-low-pass-breadboard.schematic.json');
if (fs.existsSync(ex)) {
  const [fc2] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
  await fc2.setFiles(ex);
  await sleep(800);
  await key('Home');
  await sleep(400);
  await page.screenshot({ path: path.join(OUT, 'example-33.png'), clip: { x: box.x, y: box.y, width: box.width, height: box.height } });
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
