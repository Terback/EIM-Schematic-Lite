// EIM Schematic Lite V2: Simulation Results Export (Microsoft Edge via playwright-core). Optional
// and self-contained, like sim.mjs: install with `npm install`.
//   1. start the app:  npm run dev -- --port 4317
//   2. run:            cd e2e && npm run results-export
// usage: node results-export.mjs <baseUrl> <outputDir>
// Opens examples (DC schematic / breadboard, RC transient schematic / breadboard, NE555 schematic /
// breadboard, MEGO + VEGO, Zoolark on a breadboard), runs the simulation and exports through the
// Export dialog: the clean default equals the export without a simulation, presets and options put
// the simulated values (the ones on the canvas) into the file, PNG / SVG, region, below / beside,
// the document and the view are never changed; then the waveform viewer's PNG / SVG / CSV export.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output/results-export';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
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
await page.waitForTimeout(500);

const key = async (k) => {
  if (!/^Escape$/.test(k)) await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.keyboard.press(k);
};
const state = () => page.evaluate(() => {
  const s = window.__schematic.getState();
  return { doc: JSON.stringify(s.doc), view: JSON.stringify(s.view), past: s.past?.length ?? null };
});
const running = () => page.evaluate(() => !!document.querySelector('[data-testid=sim-panel]'));
const toggleRun = () => page.click('[data-testid=sim-run]');
const stopSim = async () => {
  if (await running()) await toggleRun();
  await page.waitForTimeout(200);
};
const waitTran = async (ms = 60000) => {
  try {
    await page.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: ms });
    return true;
  } catch {
    return false;
  }
};
const waitDc = async () => {
  try {
    await page.waitForFunction(() => {
      const tags = [...document.querySelectorAll('[data-testid=probe-tag]')];
      const inst = [...document.querySelectorAll('[data-testid=inst-value]')];
      return tags.length ? tags.every((t) => t.getAttribute('data-value')) : inst.length > 0 && inst.every((x) => x.textContent.trim());
    }, null, { timeout: 20000 });
    return true;
  } catch {
    return false;
  }
};
const open = async (file) => {
  await stopSim();
  const p = fileURLToPath(new URL(`../examples/v2/${file}.schematic.json`, import.meta.url));
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
  await fc.setFiles(p);
  await page.waitForTimeout(600);
};
const openExport = async () => {
  await key('Control+e').catch(() => {});
  if (!(await page.locator('[data-testid=export-go]').isVisible())) await page.click('[data-testid=export]');
  await page.waitForSelector('[data-testid=export-go]');
};
const closeExport = async () => {
  if (await page.locator('[data-testid=export-go]').isVisible()) await page.click('[role=dialog] button:has-text("Cancel")');
  await page.waitForTimeout(100);
};
const format = (f) => page.click(`[role=dialog] button:has-text("${f}")`);
const download = async () => {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
  const file = path.join(OUT, dl.suggestedFilename());
  await dl.saveAs(file);
  return { name: dl.suggestedFilename(), file, text: dl.suggestedFilename().endsWith('.png') ? '' : fs.readFileSync(file, 'utf8') };
};
const preview = () => page.evaluate(() => decodeURIComponent(document.querySelector('[data-testid=export-preview]')?.getAttribute('src')?.replace(/^data:image\/svg\+xml;charset=utf-8,/, '') ?? ''));
const pngSize = (file) => {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
};
const svgSize = (text) => {
  const m = /<svg[^>]* width="([\d.]+)" height="([\d.]+)"/.exec(text);
  return m ? { w: +m[1], h: +m[2] } : null;
};
const canvasTags = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid=probe-tag]')].map((t) => [t.getAttribute('data-probe'), t.getAttribute('data-value')])));
const svgTags = (text) => Object.fromEntries([...text.matchAll(/data-sim="probe" data-probe="([^"]+)" data-value="([^"]*)"/g)].map((m) => [m[1], m[2].replace(/&amp;/g, '&')]));
const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

// Clean export of a file without simulation, for the "default is unchanged" comparison.
const cleanSvg = async (label) => {
  await openExport();
  await format('SVG');
  const out = await download();
  fs.renameSync(out.file, path.join(OUT, `${label}-clean.svg`));
  return out.text;
};

const CASES = [
  { file: '01-voltage-divider', tran: false, label: 'dc-schematic' },
  { file: '29-divider-breadboard', tran: false, label: 'dc-breadboard' },
  { file: '25-mego-vego-ohms-law', tran: false, label: 'mego-vego', instruments: true },
  { file: '09-rc-charging', tran: true, label: 'rc-schematic' },
  { file: '32-rc-charging-breadboard', tran: true, label: 'rc-breadboard' },
  { file: '23-555-astable', tran: true, label: 'ne555-schematic' },
  { file: '35-555-astable-breadboard', tran: true, label: 'ne555-breadboard' },
  { file: '33-zoolark-low-pass-breadboard', tran: true, label: 'zoolark-breadboard', zoolark: true },
];

for (const c of CASES) {
  await open(c.file);
  const L = c.label;
  const before = await cleanSvg(`${L}-nosim`);
  check(`${L}: clean export has no simulation content`, !/data-sim=/.test(before) && !before.includes('data-testid'));

  // Options are disabled without a simulation.
  await openExport();
  const st0 = await page.getAttribute('[data-testid=export-sim-status]', 'data-status');
  const dis = await page.isDisabled('[data-testid=export-preset-report]');
  check(`${L}: without a simulation the result options are disabled`, st0 === 'none' && dis, st0);
  await closeExport();

  await toggleRun();
  const ok = c.tran ? await waitTran() : await waitDc();
  await page.waitForTimeout(400);
  check(`${L}: simulation finished`, ok);
  const s0 = await state();

  // Default = Clean Diagram = the same file as without a simulation.
  await openExport();
  const st = await page.getAttribute('[data-testid=export-sim-status]', 'data-status');
  check(`${L}: results status ok`, st === 'ok', st);
  check(`${L}: Clean Diagram preset is the default`, (await page.getAttribute('[data-testid=export-preset-clean]', 'aria-pressed')) === 'true');
  await format('SVG');
  const clean = await download();
  check(`${L}: default export identical to the export without simulation`, clean.text === before);

  // Annotated Circuit: probe values on the export = the values on the canvas.
  const tags = await canvasTags();
  await openExport();
  await page.click('[data-testid=export-preset-annotated]');
  await page.waitForTimeout(150);
  const pv = await preview();
  check(`${L}: preview shows the annotated circuit`, pv.includes('data-sim="marks"') && (pv.includes('data-sim="probe"') || !Object.keys(tags).length) && !pv.includes('data-sim="panels"'));
  await format('SVG');
  const ann = await download();
  fs.renameSync(ann.file, path.join(OUT, `${L}-annotated.svg`));
  check(`${L}: annotated SVG = preview`, ann.text === pv);
  check(`${L}: probe readings equal the canvas tags`, (Object.keys(tags).length > 0 || c.instruments) && same(svgTags(ann.text), tags), JSON.stringify(svgTags(ann.text)));
  check(`${L}: no editor UI in the export`, !ann.text.includes('data-testid') && !/sim-panel|toolbar|sidebar/.test(ann.text));
  const instValues = await page.evaluate(() => [...document.querySelectorAll('[data-testid=inst-value]')].map((x) => x.textContent.trim()).filter(Boolean));
  if (c.zoolark) check(`${L}: Zoolark shows the simulated scope screen`, /data-zoolark-scope="(tran|dc)"/.test(ann.text) && !ann.text.includes('data-zoolark-scope="none"'));

  // Full Lab Report: PNG at 3× and SVG, below and beside.
  await openExport();
  await page.click('[data-testid=export-preset-report]');
  await page.click('[data-testid=export-layout-below]');
  await page.waitForTimeout(150);
  await format('SVG');
  const rep = await download();
  fs.renameSync(rep.file, path.join(OUT, `${L}-report-below.svg`));
  if (c.instruments) check(`${L}: instrument readings in the report = the simulation panel`, instValues.length >= 2 && instValues.every((v) => rep.text.includes(v.replace(/&/g, '&amp;'))), instValues.join(' | '));
  check(`${L}: report has table and summary`, rep.text.includes('data-sim="table"') && rep.text.includes('data-sim="summary"'));
  if (c.tran) {
    const traces = (rep.text.match(/data-sim="trace"/g) ?? []).length;
    const rowsShown = await page.evaluate(() => document.querySelectorAll('[data-testid=wave-trace]').length);
    check(`${L}: report waveforms = traces in the viewer`, traces > 0 && traces === rowsShown, `${traces} vs ${rowsShown}`);
    check(`${L}: axes, units and legend`, rep.text.includes('Time (s)') && rep.text.includes('Voltage (V)') && rep.text.includes('data-sim="legend"'));
  } else check(`${L}: DC report says waveforms need a transient analysis`, rep.text.includes('Waveforms need a transient analysis'));
  await openExport();
  await page.click('[data-testid=export-preset-report]');
  await page.click('[data-testid=export-layout-beside]');
  await page.waitForTimeout(150);
  await format('SVG');
  const side = await download();
  fs.renameSync(side.file, path.join(OUT, `${L}-report-beside.svg`));
  const a = svgSize(rep.text);
  const b = svgSize(side.text);
  check(`${L}: beside is wider and shorter than below`, a && b && b.w > a.w && b.h < a.h, `${JSON.stringify(a)} ${JSON.stringify(b)}`);
  await openExport();
  await page.click('[data-testid=export-preset-report]');
  await page.click('[data-testid=export-layout-below]');
  await format('PNG');
  await page.click('[role=dialog] button:has-text("3×")');
  await page.waitForTimeout(150);
  const png = await download();
  const ps = pngSize(png.file);
  fs.renameSync(png.file, path.join(OUT, `${L}-report@3x.png`));
  check(`${L}: PNG at 3× resolution`, png.name.endsWith('-results@3x.png') && Math.abs(ps.w - Math.round(a.w * 3)) <= 1 && Math.abs(ps.h - Math.round(a.h * 3)) <= 1, `${ps.w}×${ps.h} vs ${a.w}×${a.h}`);

  // Nothing in the document or the view changed.
  const s1 = await state();
  check(`${L}: export changes neither the document nor the view nor history`, s1.doc === s0.doc && s1.view === s0.view && s1.past === s0.past);
  await stopSim();
}

// ── Region export with results ──
{
  await open('09-rc-charging');
  await toggleRun();
  await waitTran();
  await page.waitForTimeout(300);
  const plot = await page.locator('[data-testid=wave-plot]').boundingBox();
  await page.mouse.click(plot.x + plot.width * 0.3, plot.y + plot.height / 2);
  await page.keyboard.down('Shift');
  await page.mouse.click(plot.x + plot.width * 0.6, plot.y + plot.height / 2);
  await page.keyboard.up('Shift');
  await page.waitForTimeout(200);
  const inViewer = await page.evaluate(() => !!document.querySelector('[data-testid=wave-cursor-a]') && !!document.querySelector('[data-testid=wave-cursor-b]'));
  check('cursors set in the viewer', inViewer);
  await page.evaluate(() => {
    const s = window.__schematic.getState();
    s.setExportRegion({ x: 0, y: 0, w: 400, h: 300 });
    s.setDialog({ type: 'export', area: 'region' });
  });
  await page.waitForSelector('[data-testid=export-go]');
  await page.click('[data-testid=export-preset-waveform]');
  await format('SVG');
  const r = await download();
  check('region: clip path of exactly the region, plus panels', r.text.includes('<rect x="0" y="0" width="400" height="300"/></clipPath>') && r.text.includes('data-sim="waveforms"') && r.name.includes('-region-results'));
  await page.evaluate(() => window.__schematic.getState().setExportRegion(null));
}

// ── Cursors on the plot ──
{
  await openExport();
  await page.click('[data-testid=export-preset-waveform]');
  await page.waitForTimeout(150);
  const pv = await preview();
  check('cursors A and B are exported', pv.includes('data-cursor="A"') && pv.includes('data-cursor="B"') && pv.includes('Measured over A–B'));
  await closeExport();
}

// ── Standalone waveform export ──
{
  const points = await page.evaluate(() => Number(/([\d,]+) points/.exec(document.querySelector('[data-testid=wave-status]')?.textContent ?? '')?.[1]?.replace(/,/g, '')));
  const visible = await page.evaluate(() => document.querySelectorAll('[data-testid=wave-trace]').length);
  const get = async (which) => {
    await page.click('[data-testid=wave-export]');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click(`[data-testid=wave-export-${which}]`)]);
    const file = path.join(OUT, dl.suggestedFilename());
    await dl.saveAs(file);
    return { name: dl.suggestedFilename(), file };
  };
  const csv = await get('csv');
  const lines = fs.readFileSync(csv.file, 'utf8').trimEnd().split('\r\n');
  const head = lines[0].split(',');
  check('CSV: time column + one column per visible trace', head[0] === 'time (s)' && head.length === visible + 1, lines[0]);
  check('CSV: one row per simulated point', lines.length - 1 === points, `${lines.length - 1} vs ${points}`);
  check('CSV: numeric values', lines.slice(1, 50).every((l) => l.split(',').every((x) => x === '' || Number.isFinite(Number(x)))));
  const svg = await get('svg');
  const st = fs.readFileSync(svg.file, 'utf8');
  check('waveform SVG: traces, axes, legend', (st.match(/data-sim="trace"/g) ?? []).length === visible && st.includes('Time (s)') && st.includes('data-sim="legend"'));
  const png = await get('png');
  check('waveform PNG downloads', png.name.endsWith('.png') && fs.statSync(png.file).size > 5000);
  await page.screenshot({ path: path.join(OUT, 'viewer.png') });
  await stopSim();
}

// ── Dialog screenshot (Full Lab Report preview, NE555) ──
{
  await open('23-555-astable');
  await toggleRun();
  await waitTran();
  await openExport();
  await page.click('[data-testid=export-preset-report]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, 'dialog-report.png') });
  await closeExport();
  await stopSim();
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
const failed = results.filter((x) => !x.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
await browser.close();
process.exit(failed.length ? 1 : 0);
