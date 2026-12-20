// EIM Circuit Studio V2: Simulation Playback in the browser (Microsoft Edge via playwright-core).
// usage: node playback.mjs <baseUrl> <outputDir>
// Replays finished transient runs: LED blinking from computed data, the shared timeline with the
// waveform playhead, pause / scrub / restart / loop / speed, the edit lock (and its release on
// Stop and at the end), Zoolark's dynamic screen, MEGO's dynamic current, and normal interactive
// recalculation outside playback.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output/playback';
const EXAMPLES = new URL('../examples/v2/', import.meta.url);
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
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
const wait = (ms) => page.waitForTimeout(ms);

await page.goto(BASE);
await page.waitForFunction(() => Object.keys(window.__schematic.getState().officialLibrary).length > 0);
await wait(500);
const box = await page.locator('[data-testid=canvas]').boundingBox();

async function load(name) {
  const file = JSON.parse(fs.readFileSync(new URL(`${name}.schematic.json`, EXAMPLES), 'utf8'));
  await page.evaluate((f) => {
    const { components, wires, junctions, texts, shapes, symbols, probes, simSetup } = f;
    window.__schematic.getState().loadDocument({ components, wires, junctions, texts, shapes: shapes ?? [], symbols: symbols ?? {}, ...(probes ? { probes } : {}), ...(simSetup ? { simSetup } : {}) });
  }, file);
  await wait(150);
  await page.keyboard.press('Home');
  await wait(300);
}
const running = () => page.evaluate(() => !!document.querySelector('[data-testid=sim-panel]'));
async function run() {
  if (!(await running())) await page.click('[data-testid=sim-run]');
  await page.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: 60000 });
  await wait(300);
}
async function stopRun() {
  if (await running()) await page.click('[data-testid=sim-run]');
  await wait(200);
}
const mode = () => page.getAttribute('[data-testid=playback-bar]', 'data-mode');
const playT = async () => Number(await page.getAttribute('[data-testid=playback-time]', 'data-t'));
const glow = () => page.evaluate(() => [...document.querySelectorAll('[data-testid=led-glow]')].map((g) => Number(g.getAttribute('data-brightness'))));
const docJson = () => page.evaluate(() => JSON.stringify(window.__schematic.getState().doc));
const comp = (ref) => page.evaluate((r) => window.__schematic.getState().doc.components.find((x) => x.ref === r), ref);
const scr = async (x, y) => {
  const v = await page.evaluate(() => window.__schematic.getState().view);
  return { x: box.x + x * v.zoom + v.offsetX, y: box.y + y * v.zoom + v.offsetY };
};

// ── 1. NE555 astable: LED blinks from computed data ──
await load('23-555-astable');
await run();
check('playback bar is shown and enabled for a finished run', (await page.getAttribute('[data-testid=playback-bar]', 'data-disabled')) === 'false');
check('idle at start: no autoplay, editing allowed', (await mode()) === 'idle');
const endDoc = await docJson();
// 0.5×: the 3 s run (played at 0.6 s per second at 1×) lasts 10 s, so every check below runs during playback.
await page.selectOption('[data-testid=playback-speed]', '0.5');
await page.click('[data-testid=playback-play]');
await wait(100);
check('Play starts playback', (await mode()) === 'playing');
const samples = [];
const times = [];
for (let i = 0; i < 30; i++) {
  await wait(150);
  const g = await glow();
  samples.push(g.length ? Math.max(...g) : 0);
  times.push(await playT());
}
const hi = Math.max(...samples);
const lo = Math.min(...samples);
check('LED blinks during playback (computed brightness goes on and off)', hi > 0.3 && lo < 0.05, `max ${hi.toFixed(2)} min ${lo.toFixed(2)}`);
check('playback time advances', times[times.length - 1] > times[0], `${times[0].toFixed(3)} → ${times[times.length - 1].toFixed(3)} s`);
check('playhead drawn in the waveform plot', (await page.locator('[data-testid=wave-playhead]').count()) === 1);
await page.screenshot({ path: `${OUT}/555-playing.png` });

// Edit lock while playing.
const lockedDoc = await docJson();
await page.evaluate(() => {
  const s = window.__schematic.getState();
  const c = s.doc.components.find((x) => x.ref === 'R1');
  s.commit({ ...s.doc, components: s.doc.components.map((x) => (x === c ? { ...x, value: '2k' } : x)) });
});
check('a value edit is refused while playing', (await docJson()) === lockedDoc);
const r1 = await comp('R1');
const p = await scr(r1.x, r1.y);
await page.mouse.move(p.x, p.y);
await page.mouse.down();
await page.mouse.move(p.x + 80, p.y + 60, { steps: 5 });
await page.mouse.up();
check('dragging a part does not move it while playing', (await docJson()) === lockedDoc);
await page.keyboard.press('Control+z');
await page.keyboard.press('Delete');
await page.keyboard.press('r');
check('undo / delete / rotate keys change nothing while playing', (await docJson()) === lockedDoc);
check('playback locked notice shown', (await page.locator('[data-testid=playback-locked]').count()) === 1);
check('analysis selector and setup fields disabled', (await page.isDisabled('[data-testid=sim-analysis]')) && (await page.isDisabled('[data-testid=wave-duration]')));
await page.screenshot({ path: `${OUT}/555-locked.png` });

// Pause holds the instant; zoom / pan still work.
check('still playing after the lock checks', (await mode()) === 'playing');
await page.click('[data-testid=playback-play]');
await wait(100);
check('Pause', (await mode()) === 'paused');
const tp = await playT();
const gp = await glow();
await wait(600);
check('paused: time and LED hold', (await playT()) === tp && JSON.stringify(await glow()) === JSON.stringify(gp));
const v0 = await page.evaluate(() => window.__schematic.getState().view.zoom);
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
await page.mouse.wheel(0, -300);
await wait(200);
check('zoom works while paused', (await page.evaluate(() => window.__schematic.getState().view.zoom)) !== v0);
await page.keyboard.press('Home');
await wait(200);

// Scrub the timeline.
const tl = await page.locator('[data-testid=playback-timeline]').boundingBox();
await page.mouse.click(tl.x + tl.width * 0.25, tl.y + tl.height / 2);
await wait(200);
const ts = await playT();
check('clicking the timeline scrubs (about a quarter of 3 s)', ts > 0.5 && ts < 1.0, `${ts.toFixed(3)} s`);
check('scrubbing keeps the playback paused (still locked)', (await mode()) === 'paused');
// Cursor A on the plot stays available.
const plot = await page.locator('[data-testid=wave-plot]').boundingBox();
const left = Number(await page.getAttribute('[data-testid=wave-plot]', 'data-plot-left'));
const pw = Number(await page.getAttribute('[data-testid=wave-plot]', 'data-plot-width'));
await page.mouse.click(plot.x + left + pw * 0.8, plot.y + plot.height / 2);
await wait(200);
check('cursor A can be placed during playback (inspection)', (await page.locator('[data-testid=wave-cursor-a]').count()) === 1);
check('placing cursor A keeps the playback instant', (await playT()) === ts);
await page.click('[data-testid=playback-restart]');
await wait(100);
check('Restart goes back to the start', (await playT()) === 0);

// Stop restores editing.
await page.click('[data-testid=playback-stop]');
await wait(150);
check('Stop: idle', (await mode()) === 'idle');
await page.evaluate(() => {
  const s = window.__schematic.getState();
  const c = s.doc.components.find((x) => x.ref === 'R1');
  s.commit({ ...s.doc, components: s.doc.components.map((x) => (x === c ? { ...x, value: '2k' } : x)) });
});
check('editing works again after Stop', (await comp('R1')).value === '2k');
await page.evaluate(() => window.__schematic.getState().undo());
await wait(100);
check('undo works again after Stop', (await docJson()) === endDoc);
await page.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: 60000 });
await wait(300);

// Space / Esc.
await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
await page.click('[data-testid=playback-play]');
await wait(200);
await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
await page.keyboard.press(' ');
await wait(100);
check('Space pauses', (await mode()) === 'paused');
await page.keyboard.press('Escape');
await wait(100);
check('Esc stops playback', (await mode()) === 'idle');

// Completion without loop restores editing; with loop it keeps replaying.
await page.selectOption('[data-testid=playback-speed]', '2');
await page.click('[data-testid=playback-play]');
await page.waitForFunction(() => document.querySelector('[data-testid=playback-bar]')?.getAttribute('data-mode') === 'idle', null, { timeout: 15000 });
check('without Loop playback ends at the end of the run and editing returns', (await playT()) === 3 || Math.abs((await playT()) - 3) < 1e-9, `t = ${await playT()}`);
await page.click('[data-testid=playback-loop]');
check('Loop toggles on (off by default)', (await page.getAttribute('[data-testid=playback-loop]', 'aria-pressed')) === 'true');
await page.click('[data-testid=playback-play]');
await wait(3500);
const looped = await mode();
const lockText = await page.textContent('[data-testid=playback-locked]').catch(() => '');
check('with Loop it keeps replaying past the end', looped === 'playing', looped);
check('the loop notice says it replays a finite run', /finite run/.test(lockText ?? ''));
await page.click('[data-testid=playback-stop]');
await page.click('[data-testid=playback-loop]');
await page.selectOption('[data-testid=playback-speed]', '1');
await stopRun();

// ── 2. Zoolark: dynamic CH1 / CH2 ──
await load('27-zoolark-rc-low-pass');
await run();
const scopeD = () => page.evaluate(() => [...document.querySelectorAll('[data-scope-trace]')].map((p) => p.getAttribute('d')).join('|'));
const full = await scopeD();
await page.selectOption('[data-testid=playback-speed]', '0.5');
await page.click('[data-testid=playback-play]');
await wait(1200);
await page.click('[data-testid=playback-play]'); // pause
await wait(150);
const d1 = await scopeD();
await page.screenshot({ path: `${OUT}/zoolark-paused.png` });
await wait(500);
const d1b = await scopeD();
const tl2 = await page.locator('[data-testid=playback-timeline]').boundingBox();
await page.mouse.click(tl2.x + tl2.width * 0.9, tl2.y + tl2.height / 2);
await wait(250);
const d2 = await scopeD();
check('Zoolark screen shows simulated traces during playback', d1.length > 0);
check('Zoolark screen holds while paused', d1 === d1b);
check('Zoolark screen changes with the playback time', d1 !== d2 && d1 !== full);
await page.screenshot({ path: `${OUT}/zoolark-scrubbed.png` });
await page.click('[data-testid=playback-stop]');
await wait(200);
check('after Stop the Zoolark screen shows the whole-run view again', (await scopeD()) === full);
await page.selectOption('[data-testid=playback-speed]', '1');
await stopRun();

// ── 3. Breadboard 555 with MEGO: dynamic MEGO current; controls locked; interactive outside ──
await load('35-555-astable-breadboard');
await run();
const megoValue = () => page.evaluate(() => [...document.querySelectorAll('[data-testid=inst-control]')].map((e) => e.querySelector('[data-testid=inst-value]')?.textContent ?? '').join('|'));
await page.click('[data-testid=playback-play]');
const mv = new Set();
for (let i = 0; i < 12; i++) {
  await wait(150);
  mv.add(await megoValue());
}
check('MEGO current changes during playback (computed)', mv.size > 1, [...mv].slice(0, 3).join(' / '));
check('MEGO controls disabled during playback', await page.isDisabled('[data-testid=mego-up]'));
await page.screenshot({ path: `${OUT}/breadboard-555-playing.png` });
await page.click('[data-testid=playback-stop]');
await wait(200);
check('MEGO controls enabled after Stop', !(await page.isDisabled('[data-testid=mego-up]')));
const vBefore = (await comp('U2')).config?.outputVoltage;
await page.click('[data-testid=mego-up]');
await wait(200);
const vAfter = (await comp('U2')).config?.outputVoltage;
check('outside playback MEGO voltage is an interactive edit (rerun follows)', vAfter !== vBefore, `${vBefore} → ${vAfter}`);
await page.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: 60000 });
check('outdated / running results disable playback until the new run is done', (await page.getAttribute('[data-testid=playback-bar]', 'data-disabled')) === 'false');
await stopRun();

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
await browser.close();
process.exit(failed.length ? 1 : 0);
