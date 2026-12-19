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
//  - the canvas marks matching / wrong / unpaired parts and the focused difference's pins and holes;
//  - simulation comparison: DC and transient (in a worker), a mismatch after a mistake, outdated
//    after an edit;
//  - mistake builds from the Experiments dialog; an ambiguous pairing the user confirms;
//  - reference / target regions chosen from the selection, without changing the document;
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
      absent: p.querySelector('[data-testid=compare-absent]')?.getAttribute('data-absent') ?? null,
      actions: p.querySelectorAll('[data-testid^=compare-action-]').length,
      findings: [...p.querySelectorAll('[data-testid=compare-finding]')].map((f) => ({ kind: f.getAttribute('data-kind'), severity: f.getAttribute('data-severity'), text: f.textContent })),
    };
  });
const state = () => page.evaluate(() => {
  const s = window.__schematic.getState();
  return { doc: s.doc, fileName: s.fileName, dirty: s.dirty, selection: s.selection, netHighlight: s.netHighlight, past: s.past?.length ?? s.history?.past?.length ?? null };
});
const simResult = () =>
  page.evaluate(() => {
    const r = document.querySelector('[data-testid=compare-sim-result]');
    if (!r) return null;
    const rows = [...document.querySelectorAll('[data-testid=compare-sim-row]')];
    const title = r.querySelector('p')?.textContent ?? '';
    return {
      status: r.getAttribute('data-status'),
      outdated: r.getAttribute('data-outdated'),
      summary: r.querySelector('[data-testid=compare-sim-summary]')?.textContent ?? '',
      title,
      analysis: /transient/.test(title) ? 'transient' : 'dc',
      rows: rows.length,
      bad: rows.filter((x) => x.getAttribute('data-ok') === 'false').length,
    };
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
    practice: document.querySelectorAll('[data-testid=experiment-practice]').length,
    builds: [...document.querySelectorAll('[data-testid=experiment-build]')].map((b) => b.getAttribute('data-file')),
  }));
  check('Experiments lists the nine practice templates', d.items.length === 9 && d.items[0] === '29-divider' && d.items[7] === '36-rc-charge-discharge' && d.items[8] === '37-battery-led', d.items.join(','));
  check('templates are labelled as not official EIM experiments', /not official EIM experiments/.test(d.note) && d.practice === 9, d.note);
  check('nine extra builds: other layouts and mistakes to find', d.builds.length === 9 && d.builds.includes('verify/30-led-switch-led-reversed'), d.builds.join(','));
  await page.screenshot({ path: path.join(OUT, '01-experiments.png') });
}

// ── 2. Finished build: a copy that matches ──
await page.click('[data-testid=experiment][data-id="29-divider"] [data-testid=experiment-solution]');
await page.waitForSelector('[data-testid=compare-panel]');
await page.waitForTimeout(400);
{
  const p = await panel();
  const s = await state();
  check('Finished build opens an untitled copy (never the template file)', s.fileName === '29-divider-finished-build.schematic.json' && s.dirty, `${s.fileName} dirty=${s.dirty}`);
  check('the copy holds the breadboard build', s.doc.components.some((c) => c.symbolId === 'bb-half-400'));
  check('Compare panel: the build matches the template', p?.ok === 'true' && /breadboard matches the schematic/.test(p.summary) && p.findings.length === 0, p?.summary);
  check('the panel names the read-only template', /“Voltage divider” template \(read-only\)/.test(p?.source ?? ''), p?.source);
  const marks = await page.evaluate(() => [...document.querySelectorAll('[data-testid=compare-status]')].map((m) => m.getAttribute('data-status')));
  check('every compared part on the canvas is marked as matching', marks.length === 3 && marks.every((m) => m === 'ok'), marks.join(','));
  await page.click('[data-testid=compare-sim-run]');
  await page.waitForSelector('[data-testid=compare-sim-result]');
  const sim = await simResult();
  check('Compare simulations (DC): the same voltages and currents', sim.status === 'match' && sim.rows > 0 && sim.bad === 0, sim.summary);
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
  const outdated = await simResult();
  check('the earlier simulation comparison is marked out of date', outdated.outdated === 'true');
  const marks = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid=compare-status]')].map((m) => [m.getAttribute('data-id'), m.getAttribute('data-status')])));
  check('the canvas marks the parts involved as wrong', marks['c-R2-4'] === 'problem' && marks['c-R1-3'] === 'problem', JSON.stringify(marks));
  const docMid = JSON.stringify((await state()).doc);
  await page.click('[data-testid=compare-finding]');
  await page.waitForTimeout(300);
  const s = await state();
  const r2 = s.doc.components.find((c) => c.ref === 'R2');
  check('clicking a difference selects the parts', s.selection.includes(r2.id), s.selection.join(','));
  check('… and highlights the breadboard strip', s.netHighlight?.terminal?.component === 'c-BB1-1', JSON.stringify(s.netHighlight));
  const shown = await page.evaluate(() => ({ pins: document.querySelectorAll('[data-testid=compare-pin]').length, holes: document.querySelectorAll('[data-testid=compare-hole]').length }));
  check('… and rings the pins and holes involved', shown.pins >= 2 && shown.holes >= 2, JSON.stringify(shown));
  await page.click('[data-testid=compare-sim-run]');
  await page.waitForFunction(() => document.querySelector('[data-testid=compare-sim-result]')?.getAttribute('data-outdated') === 'false');
  const mis = await simResult();
  check('simulation: the readings differ, explained by the wiring', mis.status === 'mismatch' && mis.bad > 0 && /wiring differs/.test(mis.summary), mis.summary);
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
  check('opening another project drops the template reference', /in this drawing/.test(o.source) && o.absent === 'schematic' && o.findings.length === 0 && o.actions === 3, `${o.absent} | ${o.source}`);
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
  check('Use this drawing only: a build without a schematic has nothing to compare (no misleading findings, three actions)', q.absent === 'schematic' && q.findings.length === 0 && q.actions === 3 && /in this drawing/.test(q.source), String(q.absent));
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

// ── 6b. A mistake build and a transient comparison ──
await more('more-experiments');
await page.click('[data-testid=experiment-build][data-file="verify/30-led-switch-led-reversed"]');
await page.waitForTimeout(600);
{
  const p = await panel();
  check('a mistake build: the reversed LED is found', p.findings.length === 1 && p.findings[0].kind === 'reversed' && /D1 is the wrong way round/.test(p.findings[0].text), p.findings.map((f) => f.text).join(' | '));
  await page.click('[data-testid=compare-sim-run]');
  await page.waitForSelector('[data-testid=compare-sim-result]');
  const sim = await simResult();
  check('… and its LED current differs in the simulation', sim.status === 'mismatch', sim.summary);
  await page.screenshot({ path: path.join(OUT, '05-reversed-led.png') });
}
await more('more-experiments');
await page.click('[data-testid=experiment][data-id="36-rc-charge-discharge"] [data-testid=experiment-solution]');
await page.waitForTimeout(600);
{
  const p = await panel();
  check('RC charge / discharge build matches its schematic', p.ok === 'true', p.summary);
  await page.click('[data-testid=compare-sim-run]');
  await page.waitForSelector('[data-testid=compare-sim-result]', { timeout: 30000 });
  const sim = await simResult();
  check('transient comparison (in a worker): the same waveforms', sim.status === 'match' && sim.analysis === 'transient' && sim.bad === 0, `${sim.title} ${sim.summary}`);
  await page.screenshot({ path: path.join(OUT, '06-transient.png') });
}

// ── 6c. An ambiguous pairing the user confirms ──
{
  const sch = JSON.parse(fs.readFileSync(example('29-divider-schematic'), 'utf8'));
  sch.components = sch.components.map((c) => (c.ref === 'R2' ? { ...c, value: '1k' } : c));
  const bb = JSON.parse(fs.readFileSync(example('29-divider-breadboard'), 'utf8'));
  // Both 1k resistors lifted off the board and renamed: nothing tells which is which.
  bb.components = bb.components.map((c) =>
    c.ref === 'R1' ? { ...c, ref: 'RB', y: c.y + 400, mount: undefined } : c.ref === 'R2' ? { ...c, ref: 'RA', value: '1k', y: c.y + 500, mount: undefined } : c,
  );
  const schFile = path.join(OUT, 'ambiguous-schematic.schematic.json');
  const bbFile = path.join(OUT, 'ambiguous-build.schematic.json');
  fs.writeFileSync(schFile, JSON.stringify(sch));
  fs.writeFileSync(bbFile, JSON.stringify(bb));
  await open(bbFile);
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-testid=compare-file]')]);
  await fc.setFiles(schFile);
  await page.waitForTimeout(500);
  const p = await panel();
  const choices = await page.evaluate(() => document.querySelectorAll('[data-testid=compare-choice]').length);
  check('an undecidable pairing asks the user', p.findings.some((f) => f.kind === 'ambiguous') && choices === 2, `${choices} choices`);
  const docBefore = JSON.stringify((await state()).doc);
  const sel = page.locator('[data-testid=compare-choice]').first();
  const other = await sel.evaluate((el) => [...el.options].find((o) => !o.selected).value);
  await sel.selectOption(other);
  await page.waitForTimeout(300);
  const q = await panel();
  check('choosing a pairing removes the question', !q.findings.some((f) => f.kind === 'ambiguous'), q.findings.map((f) => f.kind).join(','));
  check('… shows "Forget my pairings"', await page.isVisible('[data-testid=compare-reset-pairs]'));
  check('… and changes nothing in the drawing', JSON.stringify((await state()).doc) === docBefore);
  await page.screenshot({ path: path.join(OUT, '07-ambiguous.png') });
  await page.click('[data-testid=compare-reset-pairs]');
  await page.waitForTimeout(200);
  check('forgetting the pairing asks again', (await panel()).findings.some((f) => f.kind === 'ambiguous'));
}

// ── 6d. Regions chosen from the selection ──
{
  const a = JSON.parse(fs.readFileSync(example('29-divider-schematic'), 'utf8'));
  const b = JSON.parse(fs.readFileSync(example('29-divider-schematic'), 'utf8'));
  const ren = { R1: 'RX', R2: 'RY', U1: 'PS' };
  const dx = 1200;
  const both = {
    ...a,
    components: [...a.components, ...b.components.map((c) => ({ ...c, id: `t-${c.id}`, ref: ren[c.ref] ?? c.ref, x: c.x + dx }))],
    wires: [...a.wires, ...b.wires.map((w) => ({ ...w, id: `t-${w.id}`, a: { x: w.a.x + dx, y: w.a.y }, b: { x: w.b.x + dx, y: w.b.y } }))],
    texts: [...a.texts, ...b.texts.map((t) => ({ ...t, id: `t-${t.id}`, x: t.x + dx }))],
    junctions: [...a.junctions, ...b.junctions.map((j) => ({ ...j, id: `t-${j.id}`, x: j.x + dx }))],
    probes: [],
  };
  const file = path.join(OUT, 'two-schematics.schematic.json');
  fs.writeFileSync(file, JSON.stringify(both));
  await open(file);
  const docBefore = JSON.stringify((await state()).doc);
  const pastBefore = await page.evaluate(() => window.__schematic.getState().past.length);
  await page.evaluate(() => {
    const s = window.__schematic.getState();
    s.setSelection(s.doc.components.filter((c) => !c.id.startsWith('t-')).map((c) => c.id));
  });
  await page.click('[data-testid=compare-region-reference-set]');
  await page.waitForTimeout(300);
  const p = await panel();
  const text = await page.textContent('[data-testid=compare-region-reference-text]');
  check('reference region from the selection: the other copy matches it', p.ok === 'true' && /regions of this drawing/.test(p.source) && /selected parts/.test(text ?? ''), `${p.summary} | ${text}`);
  check('… paired by kind and value despite other references', p.findings.length === 1 && p.findings[0].kind === 'matched-by-type', p.findings.map((f) => f.text).join(' | '));
  check('choosing regions changes neither the drawing nor its history', JSON.stringify((await state()).doc) === docBefore && (await page.evaluate(() => window.__schematic.getState().past.length)) === pastBefore);
  await page.click('[data-testid=compare-region-reference-clear]');
  await page.waitForTimeout(200);
  check('back to automatic', /Automatic/.test((await page.textContent('[data-testid=compare-region-reference-text]')) ?? ''));
}

// ── 6e. A switch set differently: a non-blocking notice ──
{
  await more('more-experiments');
  await page.click('[data-testid=experiment][data-id="30-led-switch"] [data-testid=experiment-solution]');
  await page.waitForTimeout(700);
  check('LED-with-switch build matches its schematic', (await panel())?.ok === 'true', (await panel())?.summary);
  await page.evaluate(() => {
    const s = window.__schematic.getState();
    s.commit({ ...s.doc, components: s.doc.components.map((c) => (c.symbolId === 'bb-slide-switch' ? { ...c, config: { ...c.config, switchPosition: 'left' } } : c)) });
  });
  await page.waitForTimeout(400);
  const p = await panel();
  const notice = p.findings.find((f) => f.kind === 'switch-position');
  check('a different switch position is reported as a notice', notice?.severity === 'info' && /SW1 is closed in the schematic but open \(knob left\) on the breadboard/.test(notice.text), notice?.text);
  check('… which does not make the build wrong', p.ok === 'true', p.summary);
  check('… and leaves the switch marked as matching', await page.evaluate(() => [...document.querySelectorAll('[data-testid=compare-status]')].every((e) => e.getAttribute('data-status') === 'ok')));
  await page.click('[data-testid=compare-sim-run]');
  await page.waitForFunction(() => { const r = document.querySelector('[data-testid=compare-sim-result]'); return r && r.getAttribute('data-outdated') === 'false'; }, null, { timeout: 30000 });
  const sum = await page.textContent('[data-testid=compare-sim-summary]');
  check('the simulation difference is explained by the switch', /A switch is set differently/.test(sum ?? ''), sum);
  await page.screenshot({ path: path.join(OUT, '08-switch-notice.png') });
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
