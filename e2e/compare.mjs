// EIM Schematic Lite V2 Milestone 7: schematic ↔ breadboard comparison and experiment templates
// (Microsoft Edge via playwright-core). Optional and self-contained, like sim.mjs.
//   1. start the app:  npm run dev -- --port 4317
//   2. run:            cd e2e && npm run compare
// usage: node compare.mjs <baseUrl> <outputDir>
//  - More → Experiments: seven practice templates, labelled as not official;
//  - Finished build: an untitled copy opens, the Compare panel says it matches the template;
//  - moving a resistor one column: the differences name the strips; clicking one selects the
//    part and highlights the strip; undo restores the match;
//  - Build it: before anything is built, the schematic copy is checked (no false "breadboard" claim);
//  - Compare with a file…, Use this drawing only;
//  - one document holding both views: matched, no duplicate-reference warning;
//  - the panel never changes the document, its history or the export.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output/compare';
fs.mkdirSync(OUT, { recursive: true });
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const example = (f) => path.join(ROOT, 'examples', 'v2', `${f}.schematic.json`);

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
const more = async (id) => {
  await page.click('[data-testid=more-menu]');
  await page.click(`[data-testid=${id}]`);
  await page.waitForTimeout(250);
};
const panel = () =>
  page.evaluate(() => {
    const p = document.querySelector('[data-testid=compare-panel]');
    if (!p) return null;
    return {
      ok: p.querySelector('[data-testid=compare-summary]')?.getAttribute('data-ok'),
      summary: p.querySelector('[data-testid=compare-summary]')?.textContent ?? '',
      source: p.querySelector('[data-testid=compare-source]')?.textContent ?? '',
      findings: [...p.querySelectorAll('[data-testid=compare-finding]')].map((f) => ({ kind: f.getAttribute('data-kind'), severity: f.getAttribute('data-severity'), text: f.textContent })),
    };
  });
const state = () => page.evaluate(() => {
  const s = window.__schematic.getState();
  return { doc: s.doc, fileName: s.fileName, dirty: s.dirty, selection: s.selection, netHighlight: s.netHighlight, past: s.past?.length ?? s.history?.past?.length ?? null };
});
/** Move a component (by ref) as one undoable edit. */
const moveRef = (ref, dx) =>
  page.evaluate(([ref, dx]) => {
    const s = window.__schematic.getState();
    s.commit({ ...s.doc, components: s.doc.components.map((c) => (c.ref === ref && !c.symbolId.startsWith('bb-half') ? { ...c, x: c.x + dx } : c)) });
  }, [ref, dx]);

// ── 1. Experiments dialog ──
await more('more-experiments');
{
  const d = await page.evaluate(() => ({
    items: [...document.querySelectorAll('[data-testid=experiment]')].map((e) => e.getAttribute('data-id')),
    note: document.querySelector('[data-testid=experiments-note]')?.textContent ?? '',
    practice: document.querySelectorAll('[data-testid=experiment] .rounded.bg-slate-100').length,
  }));
  check('Experiments lists the seven practice templates', d.items.length === 7 && d.items[0] === '29-divider' && d.items[6] === '35-555-astable', d.items.join(','));
  check('templates are labelled as not official EIM experiments', /not official EIM experiments/.test(d.note) && d.practice === 7, d.note);
  await page.screenshot({ path: path.join(OUT, '01-experiments.png') });
}

// ── 2. Finished build: a copy that matches ──
await page.click('[data-testid=experiment][data-id="29-divider"] [data-testid=experiment-solution]');
await page.waitForSelector('[data-testid=compare-panel]');
await page.waitForTimeout(400);
{
  const p = await panel();
  const s = await state();
  check('Finished build opens an untitled copy (never the template file)', s.fileName === '29-divider-my-build.schematic.json' && s.dirty, `${s.fileName} dirty=${s.dirty}`);
  check('the copy holds the breadboard build', s.doc.components.some((c) => c.symbolId === 'bb-half-400'));
  check('Compare panel: the build matches the template', p?.ok === 'true' && /breadboard matches the schematic/.test(p.summary) && p.findings.length === 0, p?.summary);
  check('the panel names the read-only template', /“Voltage divider” template \(read-only\)/.test(p?.source ?? ''), p?.source);
  await page.screenshot({ path: path.join(OUT, '02-matches.png') });
}

// ── 3. A mistake: R2 one column to the right ──
{
  const before = await state();
  const docBefore = JSON.stringify(before.doc);
  await moveRef('R2', 10);
  await page.waitForTimeout(300);
  const p = await panel();
  const kinds = p.findings.map((f) => f.kind);
  check('moving R2 one column: differences found', p.ok === 'false' && kinds.includes('missing-connection'), kinds.join(','));
  check('the difference names the strips (columns 14 and 15)', p.findings.some((f) => /column 14, rows A–E/.test(f.text) && /column 15, rows A–E/.test(f.text)), p.findings[0]?.text);
  const docMid = JSON.stringify((await state()).doc);
  await page.click('[data-testid=compare-finding]');
  await page.waitForTimeout(300);
  const s = await state();
  const r2 = s.doc.components.find((c) => c.ref === 'R2');
  check('clicking a difference selects the parts', s.selection.includes(r2.id), s.selection.join(','));
  check('… and highlights the breadboard strip', s.netHighlight?.terminal?.component === 'c-BB1-1', JSON.stringify(s.netHighlight));
  check('the panel changed nothing in the document', JSON.stringify(s.doc) === docMid);
  await page.screenshot({ path: path.join(OUT, '03-difference.png') });
  await key('Escape');
  await key('Control+z');
  await page.waitForTimeout(300);
  const back = await panel();
  check('undo restores the match', back.ok === 'true' && JSON.stringify((await state()).doc) === docBefore, back.summary);
}

// ── 4. Build it: nothing built yet ──
await more('more-experiments');
await page.click('[data-testid=experiment][data-id="30-led-switch"] [data-testid=experiment-start]');
await page.waitForTimeout(600);
{
  const p = await panel();
  const s = await state();
  check('Build it opens a copy of the schematic', s.fileName === '30-led-switch-my-build.schematic.json' && !s.doc.components.some((c) => c.symbolId.startsWith('bb-')));
  check('before building, the panel checks the schematic (no breadboard claim)', p.ok === 'true' && /schematic matches the reference/.test(p.summary) && !/breadboard matches/.test(p.summary), p.summary);
}

// ── 5. Compare with a file ──
await open(example('30-led-switch-breadboard'));
{
  const o = await panel();
  check('opening another project drops the template reference', /in this drawing/.test(o.source) && /Nothing to compare yet/.test(o.summary), `${o.summary} | ${o.source}`);
  await page.evaluate(() => window.__schematic.getState().commit({ ...window.__schematic.getState().doc }));
  const u = await page.evaluate(() => window.__schematic.getState().past.length);
  check('(an ordinary edit is not a document load)', u === 1, String(u));
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-testid=compare-file]')]);
  await fc.setFiles(example('30-led-switch-schematic'));
  await page.waitForTimeout(500);
  const p = await panel();
  check('Compare with a file: the breadboard file matches the schematic file', p.ok === 'true' && /30-led-switch-schematic\.schematic\.json/.test(p.source), `${p.summary} | ${p.source}`);
  await page.click('[data-testid=compare-this]');
  await page.waitForTimeout(300);
  const q = await panel();
  check('Use this drawing only: a build without a schematic has nothing to compare', /Nothing to compare yet/.test(q.summary) && /in this drawing/.test(q.source), q.summary);
}

// ── 6. One document holding both views ──
{
  const sch = JSON.parse(fs.readFileSync(example('34-bjt-switch-schematic'), 'utf8'));
  const bb = JSON.parse(fs.readFileSync(example('34-bjt-switch-breadboard'), 'utf8'));
  const dy = 900;
  const p = (id) => `s-${id}`;
  const both = {
    ...bb,
    symbols: { ...sch.symbols, ...bb.symbols },
    components: [...bb.components, ...sch.components.map((c) => ({ ...c, id: p(c.id), y: c.y + dy }))],
    wires: [...bb.wires, ...sch.wires.map((w) => ({ ...w, id: p(w.id), a: { x: w.a.x, y: w.a.y + dy }, b: { x: w.b.x, y: w.b.y + dy } }))],
    texts: [...bb.texts, ...sch.texts.map((t) => ({ ...t, id: p(t.id), y: t.y + dy }))],
    junctions: [...bb.junctions, ...sch.junctions.map((j) => ({ ...j, id: p(j.id), y: j.y + dy }))],
    probes: [],
  };
  const file = path.join(OUT, 'bjt-both-views.schematic.json');
  fs.writeFileSync(file, JSON.stringify(both));
  await open(file);
  const q = await panel();
  check('one document with both views: the build matches its schematic', q.ok === 'true' && /breadboard matches the schematic/.test(q.summary), q.summary);
  await page.screenshot({ path: path.join(OUT, '04-both-views.png') });
  await more('more-connections');
  const dup = await page.evaluate(() => document.querySelectorAll('[data-testid=diagnostic][data-code=duplicate-ref]').length);
  check('Check connections: no duplicate-reference warning for one part per view', dup === 0, String(dup));
  check('opening Check connections closes the Compare panel', !(await panel()));
  // Two R-B parts in the build: a real duplicate is still reported.
  await page.evaluate(() => {
    const s = window.__schematic.getState();
    s.commit({ ...s.doc, components: s.doc.components.map((c) => (c.ref === 'RLED' && !c.id.startsWith('s-') ? { ...c, ref: 'RB' } : c)) });
  });
  await page.waitForTimeout(300);
  const dup2 = await page.evaluate(() => document.querySelectorAll('[data-testid=diagnostic][data-code=duplicate-ref]').length);
  check('a duplicate within one view is still reported', dup2 === 1, String(dup2));
  await key('Control+z');
  await more('more-compare');
}

// ── 7. Comparison state is session only ──
{
  const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => /compare|experiment/i.test(k)));
  check('nothing about the comparison is stored in the browser', keys.length === 0, keys.join(','));
  const d = (await state()).doc;
  check('the document carries no comparison data', !('compare' in d) && !('reference' in d) && !('template' in d));
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
await browser.close();
process.exit(failed ? 1 : 0);
