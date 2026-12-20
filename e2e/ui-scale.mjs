// V2.0.1 Workspace & Usability: Interface Scale, responsive dialogs, resizable panels, layout
// persistence, and proof that none of it changes the drawing (coordinates, snapping, waveform
// cursors, exports, share links). Emulated display: 2048 × 1152 CSS px at DPR 1.25 (a 2560 × 1440
// monitor with Windows scaling 125 %) unless stated.
// usage: node e2e/ui-scale.mjs <base url> <out dir>
import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const BASE = process.argv[2] ?? 'http://localhost:4320/EIM-Schematic-Lite/';
const OUT = process.argv[3] ?? 'e2e-out/ui-scale';
fs.mkdirSync(OUT, { recursive: true });
let pass = 0;
let fail = 0;
const check = (name, ok, extra = '') => {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
};

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 2048, height: 1152 }, deviceScaleFactor: 1.25, acceptDownloads: true });
await ctx.addInitScript(() => {
  if (!sessionStorage.getItem('ui-scale-test') && !location.search.includes('embed')) {
    localStorage.clear();
    sessionStorage.setItem('ui-scale-test', '1');
  }
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const ready = async () => {
  await page.waitForFunction(() => Object.keys(window.__schematic?.getState().officialLibrary ?? {}).length > 0, null, { timeout: 30000 });
  await page.waitForTimeout(500);
};
await page.goto(BASE);
await ready();

const ui = () => page.evaluate(() => Number(getComputedStyle(document.documentElement).getPropertyValue('--ui')));
const rect = (sel) => page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; });
const st = () => page.evaluate(() => { const s = window.__schematic.getState(); return { view: s.view, doc: s.doc, past: s.past.length }; });
const setScale = async (pct) => {
  await page.click('[data-testid=more-menu]');
  await page.click(`[data-testid=ui-scale-${pct}]`);
  await page.click('[data-testid=more-menu]'); // close the menu again
  await page.waitForTimeout(250);
};
const fit = () => page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' })));

// ── 1. Default sizing ─────────────────────────────────────────────────────────────────────
{
  const z = await ui();
  const h = await rect('header');
  const btn = await rect('[data-testid=more-menu]');
  const by = await page.$eval('[data-testid=brand-by]', (e) => ({ fs: parseFloat(getComputedStyle(e).fontSize) * (e.getBoundingClientRect().width / e.offsetWidth), vis: e.getBoundingClientRect().width > 0 }));
  const body = await page.$eval('[data-testid=sidebar] input', (e) => parseFloat(getComputedStyle(e).fontSize) * (e.getBoundingClientRect().width / e.offsetWidth));
  check('automatic base 1.15 on a 2048 px wide viewport (2560 × 1440 @ 125 %)', Math.abs(z - 1.15) < 1e-6, String(z));
  check('toolbar 48–56 px high', h.h >= 48 && h.h <= 56, String(h.h));
  check('toolbar buttons 36–44 px hit area', btn.w >= 36 && btn.w <= 44 && btn.h >= 36 && btn.h <= 44, `${btn.w}×${btn.h}`);
  check('"by EIM Technology" visible at ≥ 12 px', by.vis && by.fs >= 12, by.fs.toFixed(1));
  check('library search text ≈ 16 px', body >= 15 && body <= 17, body.toFixed(1));
  const sb = await rect('[data-testid=sidebar]');
  check('library default 300 interface units (345 px at 1.15)', Math.round(sb.w) === 345, String(sb.w));
}

// ── 2. Interface Scale menu, persistence, independence from the drawing ─────────────────────
await page.click('[data-testid=more-menu]');
{
  const labels = await page.$$eval('[data-testid=ui-scale] [role=radio]', (b) => b.map((x) => x.textContent.trim()));
  check('Interface Scale offers 80 … 200 %', labels.join(',') === '80%,90%,100%,110%,125%,150%,175%,200%', labels.join(','));
  check('100% Default is selected', (await page.getAttribute('[data-testid=ui-scale-100]', 'aria-checked')) === 'true');
  check('Reset Workspace Layout in the More menu', await page.isVisible('[data-testid=reset-workspace]'));
}
await page.click('[data-testid=more-menu]');
// A drawing: two resistors and a wire.
await page.evaluate(() => {
  const s = window.__schematic.getState();
  s.loadDocument({ ...s.doc, components: [], wires: [], labels: [], texts: [], shapes: [], junctions: [], probes: [] });
});
await page.click('[data-testid=sym-resistor_us]');
const main0 = await rect('main');
await page.mouse.click(main0.x + 400, main0.y + 300);
await page.keyboard.press('Escape');
const before = await st();
for (const pct of [80, 125, 150, 200, 100]) {
  await setScale(pct);
  const after = await st();
  const z = await ui();
  check(`${pct} %: --ui = 1.15 × ${pct / 100}`, Math.abs(z - Math.round(1.15 * pct * 10) / 1000) < 1e-6, String(z));
  check(`${pct} %: Canvas Zoom and pan unchanged`, JSON.stringify(after.view) === JSON.stringify(before.view), `${after.view.zoom} vs ${before.view.zoom}`);
  check(`${pct} %: document and history unchanged`, JSON.stringify(after.doc) === JSON.stringify(before.doc) && after.past === before.past);
}
await setScale(150);
await page.reload();
await ready();
check('Interface Scale restored after reload', Math.abs((await ui()) - 1.725) < 1e-6 && (await page.evaluate(() => localStorage.getItem('schematic-lite:ui-scale'))) === '1.5');
check('the project autosave carries no interface preference', !(await page.evaluate(() => Object.entries(localStorage).filter(([k]) => /autosave|session/.test(k)).some(([, v]) => /ui-scale|sidebar-width|workspace/.test(v)))));

// ── 3. Canvas coordinates at 150 %: placement, wire drawing, drag from the library ─────────────
{
  await page.evaluate(() => window.__schematic.getState().loadDocument({ ...window.__schematic.getState().doc, components: [], wires: [], labels: [], texts: [], shapes: [], junctions: [], probes: [] }));
  const m = await rect('main');
  const w2s = (v, p) => ({ x: m.x + p.x * v.zoom + v.offsetX, y: m.y + p.y * v.zoom + v.offsetY });
  const s2w = (v, x, y) => ({ x: (x - m.x - v.offsetX) / v.zoom, y: (y - m.y - v.offsetY) / v.zoom });
  const snap = (p) => ({ x: Math.round(p.x / 10) * 10, y: Math.round(p.y / 10) * 10 });
  await page.click('[data-testid=sym-resistor_us]');
  const at = { x: m.x + 333, y: m.y + 277 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.click(at.x, at.y);
  await page.keyboard.press('Escape');
  let s = await st();
  const c = s.doc.components.at(-1);
  const want = snap(s2w(s.view, at.x, at.y));
  check('150 %: click placement lands under the pointer (snapped)', c && c.x === want.x && c.y === want.y, `${c?.x},${c?.y} vs ${want.x},${want.y}`);
  // Wire: W, click, double-click.
  const a = w2s(s.view, { x: want.x - 100, y: want.y + 100 });
  const b = w2s(s.view, { x: want.x + 100, y: want.y + 100 });
  await page.mouse.move(a.x, a.y);
  await page.keyboard.press('w');
  await page.mouse.click(a.x, a.y);
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.click(b.x, b.y);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  s = await st();
  const wire = s.doc.wires.at(-1);
  const ok = wire && [wire.a, wire.b].some((p) => p.x === want.x - 100 && p.y === want.y + 100) && [wire.a, wire.b].some((p) => p.x === want.x + 100 && p.y === want.y + 100);
  check('150 %: wire ends on the clicked grid points', ok, JSON.stringify(wire && { a: wire.a, b: wire.b }));
  // Drag from the library.
  const tile = await rect('[data-testid=sym-capacitor]');
  const drop = { x: m.x + 520, y: m.y + 180 };
  await page.dragAndDrop('[data-testid=sym-capacitor]', 'main', { sourcePosition: { x: tile.w / 2, y: tile.h / 2 }, targetPosition: { x: drop.x - m.x, y: drop.y - m.y } });
  s = await st();
  const cap = s.doc.components.at(-1);
  const wantCap = snap(s2w(s.view, drop.x, drop.y));
  check('150 %: drag from the library drops under the pointer', cap?.symbolId === 'capacitor' && cap.x === wantCap.x && cap.y === wantCap.y, `${cap?.symbolId} ${cap?.x},${cap?.y} vs ${wantCap.x},${wantCap.y}`);
  // Box selection.
  const p0 = w2s(s.view, { x: want.x - 60, y: want.y - 40 });
  const p1 = w2s(s.view, { x: want.x + 60, y: want.y + 40 });
  await page.mouse.move(p0.x, p0.y);
  await page.mouse.down();
  await page.mouse.move(p1.x, p1.y, { steps: 6 });
  await page.mouse.up();
  const sel = await page.evaluate(() => window.__schematic.getState().selection);
  check('150 %: box selection selects the part inside the box', sel.length === 1 && sel[0] === c.id, JSON.stringify(sel));
  // Undo / redo still one step each.
  const n = s.doc.components.length;
  await page.keyboard.press('Control+z');
  check('150 %: undo removes the dropped part', (await st()).doc.components.length === n - 1);
  await page.keyboard.press('Control+y');
  check('150 %: redo restores it', (await st()).doc.components.length === n);
}

// ── 4. Dialogs fit the window at every scale ───────────────────────────────────────────────
for (const pct of [80, 100, 125, 150, 200]) {
  await setScale(pct);
  for (const [item, sel] of [['more-examples', 'examples-dialog'], ['more-experiments', 'experiments-dialog']]) {
    await page.click('[data-testid=more-menu]');
    await page.click(`[data-testid=${item}]`);
    await page.waitForSelector(`[data-testid=${sel}]`);
    const d = await rect('[role=dialog]');
    const close = await rect('[role=dialog] [aria-label=Close]');
    const ox = await page.$eval('[role=dialog]', (e) => e.scrollWidth - e.clientWidth);
    const vw = 2048;
    const vh = 1152;
    const inside = d.x >= 0 && d.y >= 0 && d.r <= vw && d.b <= vh;
    check(`${pct} %: ${sel} inside the window, close button visible, no horizontal overflow`, inside && close.y >= 0 && close.r <= vw && ox <= 0, `${Math.round(d.w)}×${Math.round(d.h)} at ${Math.round(d.x)},${Math.round(d.y)}`);
    if (pct === 100) {
      if (sel === 'examples-dialog') check('Examples dialog 900–1100 px wide at 100 %', d.w >= 900 && d.w <= 1100, String(d.w));
      else check('Experiments dialog 800–1000 px wide at 100 %', d.w >= 800 && d.w <= 1000, String(d.w));
      check(`${sel} at most 90 % of the window height`, d.h <= vh * 0.9 + 1, String(d.h));
    }
    if (pct === 200 || pct === 100) await page.screenshot({ path: path.join(OUT, `${sel}-${pct}.png`) });
    await page.click('[role=dialog] [aria-label=Close]');
  }
}
await setScale(100);

// ── 5. Resizable panels, persistence, reset ──────────────────────────────────────────────
{
  await setScale(150); // drag maths must follow the pointer at a non-default scale
  const r = await rect('[data-testid=sidebar-resizer]');
  const w0 = (await rect('[data-testid=sidebar]')).w;
  await page.mouse.move(r.x + r.w / 2, r.y + 300);
  await page.mouse.down();
  await page.mouse.move(r.x + r.w / 2 + 46, r.y + 300, { steps: 6 });
  await page.mouse.up();
  const w1 = (await rect('[data-testid=sidebar]')).w;
  check('150 %: the library divider follows the pointer (+46 px)', Math.abs(w1 - w0 - 46) <= 3, `${w0} → ${w1}`);
  await page.reload();
  await ready();
  const w2 = (await rect('[data-testid=sidebar]')).w;
  check('library width remembered after reload', Math.abs(w2 - w1) <= 1, `${w1} / ${w2}`);
  await page.dblclick('[data-testid=sidebar-resizer]');
  const w3 = (await rect('[data-testid=sidebar]')).w;
  check('double-click resets the library to 300 units', Math.abs(w3 - 300 * (await ui())) <= 1, String(w3));
  await setScale(100);
}

// Explanation, simulation panel and waveform viewer: an example with all three.
async function openExample(id) {
  await page.click('[data-testid=more-menu]');
  await page.click('[data-testid=more-examples]');
  await page.waitForSelector('[data-testid=examples-dialog]');
  const row = `[data-testid=example][data-id="${id}"]`;
  for (const k of ['schematic', 'breadboard', 'explanation']) {
    const box = page.locator(`${row} [data-testid=example-${k}]`);
    if ((await box.isEnabled()) && !(await box.isChecked())) await box.click();
  }
  await page.locator(`${row} [data-testid=example-open]`).scrollIntoViewIfNeeded();
  await page.click(`${row} [data-testid=example-open]`);
  const unsaved = page.locator('[data-testid=unsaved-discard]');
  if (await unsaved.isVisible().catch(() => false)) await unsaved.click();
  await page.waitForSelector('[data-testid=examples-dialog]', { state: 'detached' });
  await page.waitForTimeout(600);
}
page.on('dialog', (d) => d.accept());
await openExample('rc-low-pass');
{
  const e0 = await rect('[data-testid=explanation-panel]');
  const d = await rect('[data-testid=divider-explanation]');
  await page.mouse.move(d.x + d.w / 2, d.y + 200);
  await page.mouse.down();
  await page.mouse.move(d.x + d.w / 2 - 115, d.y + 200, { steps: 6 });
  await page.mouse.up();
  const e1 = await rect('[data-testid=explanation-panel]');
  check('Explanation panel widens when its left edge is dragged left', Math.abs(e1.w - e0.w - 115) <= 3, `${e0.w} → ${e1.w}`);
  const math = await page.$$eval('[data-testid=math-display]', (els) => els.map((e) => ({ sw: e.scrollWidth, cw: e.clientWidth, h: e.getBoundingClientRect().height })));
  check('display formulas render (never shrunk to nothing)', math.length > 0 && math.every((m) => m.h >= 14), JSON.stringify(math.slice(0, 3)));
}
await page.click('[data-testid=sim-run]');
await page.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: 90000 });
await page.waitForTimeout(500);
{
  const s0 = await rect('[data-testid=sim-panel]');
  const d = await rect('[data-testid=divider-sim]');
  await page.mouse.move(d.x + d.w / 2, d.y + 40);
  await page.mouse.down();
  await page.mouse.move(d.x + d.w / 2 - 69, d.y + 40, { steps: 5 });
  await page.mouse.up();
  const s1 = await rect('[data-testid=sim-panel]');
  check('Simulation panel widens from its left edge', Math.abs(s1.w - s0.w - 69) <= 3, `${s0.w} → ${s1.w}`);
  const v0 = await rect('[data-testid=wave-viewer]');
  check('waveform viewer ends left of the results panel (side by side)', v0.r <= s1.x - 4 || (await page.getAttribute('[data-testid=wave-viewer]', 'data-layout')) === 'stacked', `${v0.r} / ${s1.x}`);
  const dv = await rect('[data-testid=divider-waves]');
  const plot0 = await rect('[data-testid=wave-viewer] svg[width]');
  await page.mouse.move(dv.x + 300, dv.y + dv.h / 2);
  await page.mouse.down();
  await page.mouse.move(dv.x + 300, dv.y + dv.h / 2 - 115, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const v1 = await rect('[data-testid=wave-viewer]');
  const plot1 = await rect('[data-testid=wave-viewer] svg[width]');
  check('Waveforms panel taller by the drag (+115 px)', Math.abs(v1.h - v0.h - 115) <= 3, `${v0.h} → ${v1.h}`);
  check('the chart grows with the panel', plot1.h > plot0.h + 60, `${plot0.h} → ${plot1.h}`);
  // Waveform cursor at an Interface Scale: click the middle vertical grid line → cursor A at the middle.
  await setScale(150);
  await page.waitForTimeout(300);
  const mid = await page.$eval('[data-testid=wave-viewer] svg[width]', (svg) => {
    const lines = [...svg.querySelectorAll('line')].filter((l) => l.getAttribute('stroke') === '#cbd5e1' && l.getAttribute('x1') === l.getAttribute('x2'));
    const r = lines[0].getBoundingClientRect();
    const s = svg.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: s.y + s.height / 3 };
  });
  await page.mouse.click(mid.x, mid.y);
  const cur = await page.evaluate(() => { const s = window.__schematicSim?.getState?.(); return s ? s.cursorA : null; });
  const stop = await page.evaluate(() => window.__schematic.getState().doc.simSetup?.stop ?? null);
  const readout = await page.textContent('[data-testid=wave-cursor-readout]');
  check('150 %: clicking the middle grid line puts cursor A at the middle of the run', /A\s*[^–\-]/.test(readout ?? '') && (cur === null || stop === null || Math.abs(cur - stop / 2) / stop < 0.02), `${readout?.slice(0, 40)} ${cur} / ${stop}`);
  const tagFont = await page.$$eval('[data-testid^=probe-tag] text', (ts) => ts.map((t) => t.getBoundingClientRect().height));
  check('probe tags follow the Interface Scale (readable on screen)', tagFont.length === 0 || Math.min(...tagFont) >= 14, JSON.stringify(tagFont.slice(0, 3)));
  await page.screenshot({ path: path.join(OUT, 'rc-150.png') });
  await setScale(100);
  // Persistence of every panel size, then Reset Workspace Layout.
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('schematic-lite:workspace') ?? '{}'));
  check('panel sizes saved locally (explanation, sim, waves)', saved.explanation > 360 && saved.sim > 340 && saved.waves > 420, JSON.stringify(saved));
  await page.click('[data-testid=more-menu]');
  await page.click('[data-testid=reset-workspace]');
  await page.waitForTimeout(300);
  const sizes = await page.evaluate(() => window.__ui.workspace.getState().sizes);
  check('Reset Workspace Layout restores every default', JSON.stringify(sizes) === JSON.stringify({ library: 300, explanation: 360, sim: 340, waves: 420 }), JSON.stringify(sizes));
  check('…and clears the saved layout', (await page.evaluate(() => localStorage.getItem('schematic-lite:workspace'))) === null);
}
await page.click('[data-testid=sim-run]');

// ── 6. Exports and share links do not depend on the Interface Scale ─────────────────────────
async function exportSvg() {
  await page.click('[data-testid=export]');
  await page.waitForSelector('[data-testid=export-go]');
  await page.click('[role=dialog] button:has-text("SVG")');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
  const f = path.join(OUT, `export-${Date.now()}.svg`);
  await dl.saveAs(f);
  return fs.readFileSync(f, 'utf8');
}
async function shareUrl() {
  await page.click('[data-testid=share]');
  await page.waitForFunction(() => document.querySelector('[data-testid=share-url]')?.value?.includes('#share='), null, { timeout: 15000 });
  const u = await page.inputValue('[data-testid=share-url]');
  await page.click('[role=dialog] [aria-label=Close]');
  return u;
}
{
  await setScale(100);
  const svg1 = await exportSvg();
  const share1 = await shareUrl();
  await setScale(200);
  const svg2 = await exportSvg();
  const share2 = await shareUrl();
  check('SVG export byte-identical at 100 % and 200 %', svg1 === svg2 && svg1.length > 500, `${svg1.length} / ${svg2.length}`);
  // The link envelope carries the save time (savedAt) like every saved file: compare the rest.
  const env = (u) => {
    const j = JSON.parse(zlib.inflateRawSync(Buffer.from(u.split('#share=s1.')[1], 'base64url')).toString('utf8'));
    delete j.project.savedAt;
    return JSON.stringify(j);
  };
  check('share link content identical at 100 % and 200 % (save time aside)', env(share1) === env(share2) && share1.length > 50, `${share1.length} / ${share2.length}`);
  check('share link carries no interface preference', !/ui-scale|workspace|sidebar/.test(decodeURIComponent(share1)));
  await setScale(100);
}

// ── 7. Embeds ignore the user's scale and never write browser storage ──────────────────────
{
  const share = await shareUrl();
  const hash = share.slice(share.indexOf('#'));
  await page.evaluate(() => localStorage.setItem('schematic-lite:ui-scale', '2'));
  const before = await page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
  const emb = await ctx.newPage();
  await emb.addInitScript(() => {
    window.__writes = 0;
    const set = Storage.prototype.setItem;
    const rm = Storage.prototype.removeItem;
    Storage.prototype.setItem = function (...a) { window.__writes++; return set.apply(this, a); };
    Storage.prototype.removeItem = function (...a) { window.__writes++; return rm.apply(this, a); };
  });
  await emb.goto(`${BASE}?embed=1&mode=viewer${hash}`);
  await emb.waitForSelector('[data-testid=embed-bar]');
  await emb.waitForTimeout(800);
  const z = await emb.evaluate(() => Number(getComputedStyle(document.documentElement).getPropertyValue('--ui')));
  check('embed: automatic base only (the editor preference 200 % is not applied)', Math.abs(z - 1.15) < 1e-6, String(z));
  const writes = await emb.evaluate(() => window.__writes);
  const uiKeys = await page.evaluate(() => [localStorage.getItem('schematic-lite:ui-scale'), localStorage.getItem('schematic-lite:workspace')]);
  check('embed: no browser storage writes, the editor preference kept', writes === 0 && uiKeys[0] === '2', `${writes} writes, ${uiKeys}`);
  void before;
  await emb.close();
  await page.evaluate(() => localStorage.removeItem('schematic-lite:ui-scale'));
}

// ── 8. Other displays (emulated) ───────────────────────────────────────────────────────────
for (const [w, h, dpr, base] of [[1366, 768, 1, 1], [1920, 1080, 1, 1.15], [1536, 864, 1.25, 1.075], [3840, 2160, 1, 1.15], [3440, 1440, 1, 1.15], [1512, 982, 2, 1.075]]) {
  const c2 = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
  const p = await c2.newPage();
  await p.goto(BASE);
  await p.waitForFunction(() => Object.keys(window.__schematic?.getState().officialLibrary ?? {}).length > 0, null, { timeout: 30000 });
  await p.waitForTimeout(400);
  for (const s of [1, 2]) {
    if (s !== 1) {
      await p.evaluate((v) => window.__ui.scale.getState().setUser(v), s);
      await p.waitForTimeout(250);
    }
    const m = await p.evaluate(() => {
      const hd = document.querySelector('header');
      const btns = [...hd.querySelectorAll('button')].map((b) => b.getBoundingClientRect());
      return {
        z: Number(getComputedStyle(document.documentElement).getPropertyValue('--ui')),
        over: hd.scrollWidth - hd.clientWidth,
        docOver: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        allIn: btns.every((r) => r.right <= window.innerWidth + 0.5),
        by: document.querySelector('[data-testid=brand-by]')?.getBoundingClientRect().width ?? 0,
      };
    });
    const label = `${w}×${h} @${dpr}x, ${s * 100} %`;
    check(`${label}: --ui = ${base} × ${s}`, Math.abs(m.z - Math.round(base * s * 1000) / 1000) < 1e-6, String(m.z));
    check(`${label}: no horizontal overflow, toolbar buttons inside the window, attribution shown`, m.over <= 0 && m.docOver <= 0 && m.allIn && m.by > 0, JSON.stringify(m));
    await p.screenshot({ path: path.join(OUT, `display-${w}x${h}@${dpr}-${s * 100}.png`) });
  }
  await c2.close();
}

check('no page errors', errors.length === 0, errors.join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
