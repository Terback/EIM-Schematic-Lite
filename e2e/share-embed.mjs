// Share Project and Embed (V2, Microsoft Edge via playwright-core). Local checks only: a link
// that works on localhost says nothing about a public website until that site is deployed.
// usage: node share-embed.mjs <baseUrl> <outputDir>
//  - Share dialog: title, link, Copy Link, visibility text, Embed tab (modes, options, size,
//    live preview, Copy HTML / Direct Link);
//  - the link opens in an INDEPENDENT browser context (another profile) that has its own autosaved
//    work: the shared copy opens, simulates, can be edited and Reset, and the recipient's
//    autosave is never overwritten; the sender's project never changes;
//  - damaged and oversized links give readable messages and lose nothing;
//  - embeds on a separate local test page (file://): RC low-pass (viewer) and NE555
//    (interactive) demos, read-only enforcement, show options, Reset, Open in Circuit Studio,
//    no browser storage written by an embed.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const BASE = process.argv[2] ?? 'http://localhost:4173/EIM-Schematic-Lite/';
const OUT = path.resolve(process.argv[3] ?? 'output/share-embed');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};
const errors = [];
async function newPage(ctx) {
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  return page;
}
const ready = (page) => page.waitForFunction(() => Object.keys(window.__schematic?.getState().officialLibrary ?? {}).length > 0, null, { timeout: 30000 });
const state = (page) => page.evaluate(() => { const s = window.__schematic.getState(); return { doc: s.doc, fileName: s.fileName, dirty: s.dirty, past: s.past.length }; });
const noPickers = () => {
  delete window.showOpenFilePicker;
  delete window.showSaveFilePicker;
};

// ── Sender ──
const ctxA = await browser.newContext({ viewport: { width: 1500, height: 950 }, permissions: ['clipboard-read', 'clipboard-write'] });
await ctxA.addInitScript(noPickers);
const a = await newPage(ctxA);
await a.goto(BASE);
await ready(a);
await a.waitForTimeout(600);
async function openExample(page, id) {
  // Opened examples are unsaved copies: mark saved so no unsaved-work prompt appears.
  await page.evaluate(() => window.__schematic.getState().markSaved());
  await page.click('[data-testid=more-menu]');
  await page.click('[data-testid=more-examples]');
  await page.click(`[data-testid=example][data-id="${id}"] [data-testid=example-open]`);
  await page.waitForTimeout(900);
}
await openExample(a, 'rc-low-pass');
await a.evaluate(() => window.__schematic.getState().markSaved());
const sent = await state(a);
await a.click('[data-testid=share]');
await a.waitForSelector('[data-testid=share-dialog]');
check('Share dialog: title prefilled from the example', (await a.inputValue('[data-testid=share-title]')) === 'RC Low-Pass Filter');
await a.fill('[data-testid=share-title]', 'RC low-pass for the lab');
await a.waitForFunction(() => document.querySelector('[data-testid=share-url]')?.value.includes('#share=s1.'), null, { timeout: 10000 });
const url = await a.inputValue('[data-testid=share-url]');
check('a link is made on the configured address', url.startsWith(BASE) && url.includes('#share=s1.'), `${url.length} characters`);
check('the dialog explains who can see it', /Anyone who has the link/.test((await a.locator('[data-testid=share-visibility]').textContent()) ?? ''));
await a.click('[data-testid=share-copy]');
await a.waitForTimeout(300);
const clip = await a.evaluate(() => navigator.clipboard.readText().catch(() => null));
check('Copy Link puts the link on the clipboard', clip === url);
await a.screenshot({ path: path.join(OUT, '01-share-link.png') });

// Embed tab, demos.
await a.click('[data-testid=share-tab-embed]');
await a.click('[data-testid=embed-mode-viewer]');
await a.waitForSelector('[data-testid=embed-preview]');
await a.waitForTimeout(2500);
const previewOk = await a.frameLocator('[data-testid=embed-preview]').locator('[data-testid=embed-bar]').isVisible();
check('the live preview shows the embed', previewOk);
const htmlLowPass = await a.inputValue('[data-testid=embed-html]');
check('the HTML snippet is an iframe of the embed route', /^<iframe src="[^"]*\?embed=1&amp;mode=viewer&amp;show=/.test(htmlLowPass));
await a.screenshot({ path: path.join(OUT, '02-share-embed.png') });
await a.keyboard.press('Escape');
await a.waitForTimeout(200);
check('sharing changes nothing in the sender’s project', JSON.stringify((await state(a)).doc) === JSON.stringify(sent.doc) && !(await state(a)).dirty);

await openExample(a, 'ne555-astable');
await a.click('[data-testid=share]');
await a.click('[data-testid=share-tab-embed]');
await a.click('[data-testid=embed-mode-interactive]');
await a.uncheck('[data-testid=embed-show-breadboard]');
await a.waitForTimeout(400);
const htmlTimer = await a.inputValue('[data-testid=embed-html]');
await a.keyboard.press('Escape');
await openExample(a, 'led-switch');
await a.click('[data-testid=share]');
await a.click('[data-testid=share-tab-embed]');
await a.click('[data-testid=embed-mode-interactive]');
await a.waitForTimeout(400);
const ledInteractive = await a.locator('[data-testid=embed-html]').inputValue();
await a.click('[data-testid=embed-mode-viewer]');
await a.waitForTimeout(400);
const ledViewer = await a.locator('[data-testid=embed-html]').inputValue();
await a.keyboard.press('Escape');

// Oversized project.
await a.evaluate(() => {
  const s = window.__schematic.getState();
  const rnd = () => Array.from(crypto.getRandomValues(new Uint8Array(5000)), (b) => String.fromCharCode(48 + (b % 75))).join('');
  const texts = Array.from({ length: 30 }, (_, i) => ({ id: `big${i}`, kind: 'text', x: 0, y: 2000 + i * 20, text: rnd(), size: 10, rotation: 0 }));
  s.commit({ ...s.doc, texts: [...s.doc.texts, ...texts] });
});
await a.click('[data-testid=share]');
await a.waitForSelector('[data-testid=share-error]', { timeout: 15000 });
const tooBig = await a.locator('[data-testid=share-error]').textContent();
check('an oversized project is refused with a readable message (never truncated)', /too large to share as a link/.test(tooBig ?? ''), tooBig?.slice(0, 80));
check('no link is offered for it', (await a.inputValue('[data-testid=share-url]')) === '' && (await a.locator('[data-testid=share-copy]').isDisabled()));
await a.keyboard.press('Escape');

// ── Recipient: another browser profile with work of its own ──
const ctxB = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
await ctxB.addInitScript(noPickers);
const b = await newPage(ctxB);
await b.goto(BASE);
await ready(b);
await b.evaluate(() => {
  const s = window.__schematic.getState();
  s.placeSym && null;
  s.commit({ ...s.doc, texts: [{ id: 'mine', kind: 'text', x: 100, y: 100, text: 'Recipient’s own work', size: 14, rotation: 0 }] });
});
await b.waitForTimeout(1500);
const ownAutosave = await b.evaluate(() => localStorage.getItem('schematic-lite:autosave'));
check('the recipient has autosaved work of their own', /Recipient’s own work/.test(ownAutosave ?? ''));

await b.goto(url);
await ready(b);
await b.waitForFunction(() => window.__schematic.getState().doc.components.length > 0, null, { timeout: 30000 });
await b.waitForTimeout(800);
const got = await state(b);
check('the link opens the shared project in another browser profile', got.doc.components.length === sent.doc.components.length && got.doc.explanation?.title === 'RC Low-Pass Filter', got.fileName);
check('as an untitled copy named after the title', got.fileName === 'rc-low-pass-for-the-lab.schematic.json');
check('the shared-copy bar says it is not autosaved', /not autosaved/.test((await b.locator('[data-testid=shared-bar]').textContent()) ?? ''));
await b.click('[data-testid=sim-run]');
await b.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: 90000 });
check('the recipient can run the transient simulation (results recalculated)', true, (await b.locator('[data-testid=wave-status]').textContent())?.trim());
await b.screenshot({ path: path.join(OUT, '03-recipient.png') });
await b.click('[data-testid=sim-run]');
await b.waitForTimeout(300);
await b.evaluate(() => {
  const s = window.__schematic.getState();
  s.commit({ ...s.doc, components: s.doc.components.slice(1) });
});
await b.waitForTimeout(1500);
check('editing the shared copy never overwrites the recipient’s autosave', (await b.evaluate(() => localStorage.getItem('schematic-lite:autosave'))) === ownAutosave);
await b.click('[data-testid=shared-reset]');
await b.waitForTimeout(700);
check('Reset returns to the shared snapshot', (await state(b)).doc.components.length === sent.doc.components.length);
const [dl] = await Promise.all([b.waitForEvent('download', { timeout: 10000 }).catch(() => null), b.click('[data-testid=shared-save]')]);
check('Save a copy downloads the project file', !!dl && /\.json$/.test(dl.suggestedFilename()), dl?.suggestedFilename());

// Damaged link: the recipient's session comes back.
const broken = url.slice(0, url.length - 40) + 'XXXX';
const b2 = await newPage(ctxB);
await b2.goto(broken);
await ready(b2);
await b2.waitForTimeout(1500);
const toast = await b2.locator('[role=status]').textContent().catch(() => '');
const own = await state(b2);
check('a damaged link gives a readable message', /damaged|could not/.test(toast ?? ''), toast?.slice(0, 90));
check('…and the recipient’s own work is restored', own.doc.texts.some((t) => t.id === 'mine'));
await b2.goto(`${BASE}#share=s1.${'A'.repeat(130000)}`);
await ready(b2);
await b2.waitForTimeout(1200);
check('an over-long link is refused', /too long/.test((await b2.locator('[role=status]').textContent().catch(() => '')) ?? ''));

// ── Embeds on a separate page ──
const demo = path.join(OUT, 'embed-demo.html');
const fixWidth = (h) => h.replace('width="100%"', 'width="100%" data-x="1"');
fs.writeFileSync(
  demo,
  `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Embed demo</title><style>body{font:14px system-ui;margin:24px;max-width:1000px}h2{font-size:16px;margin:24px 0 8px}</style></head><body>
<h1>Embedded circuits (local test page)</h1>
<h2>RC Low-Pass Filter (viewer)</h2>${fixWidth(htmlLowPass)}
<h2>NE555 Astable (interactive, schematic only)</h2>${fixWidth(htmlTimer)}
</body></html>`,
);
const ctxC = await browser.newContext({ viewport: { width: 1100, height: 1500 } });
const c = await newPage(ctxC);
await c.goto(pathToFileURL(demo).href);
await c.waitForTimeout(4000);
const frames = c.frames().filter((f) => f.url().includes('embed=1'));
check('the demo page shows two embeds', frames.length === 2);
const [fLow, fTimer] = frames;
for (const f of frames) await f.waitForFunction(() => window.__schematic?.getState().doc.components.length > 0, null, { timeout: 30000 });
const chrome = await fLow.evaluate(() => ({ bar: !!document.querySelector('[data-testid=embed-bar]'), toolbar: !!document.querySelector('[data-testid=more-menu]'), sidebar: !!document.querySelector('[data-testid=sidebar]') }));
check('an embed shows the compact bar, not the editor tools', chrome.bar && !chrome.toolbar);
const timerParts = await fTimer.evaluate(() => window.__schematic.getState().doc.components.map((x) => x.id));
check('show options: the NE555 embed has only the schematic', timerParts.length > 0 && timerParts.every((id) => id.startsWith('s:')));
await fTimer.click('[data-testid=sim-run]');
await fTimer.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: 90000 });
check('the NE555 embed simulates', true);
await fLow.click('[data-testid=sim-run]');
await fLow.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: 90000 });
check('the RC low-pass embed simulates', true);
await c.waitForTimeout(500);
await c.screenshot({ path: path.join(OUT, '04-embed-demo.png'), fullPage: true });

// Viewer: dragging a part does not move it; keyboard edits do nothing.
const lowBefore = await fLow.evaluate(() => JSON.stringify(window.__schematic.getState().doc));
const box = await c.locator('iframe').first().boundingBox();
await c.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.5);
await c.mouse.down();
await c.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.6, { steps: 5 });
await c.mouse.up();
await fLow.evaluate(() => document.body.focus());
await c.keyboard.press('Delete');
await c.keyboard.press('Control+z');
check('viewer: drags and keys change nothing', (await fLow.evaluate(() => JSON.stringify(window.__schematic.getState().doc))) === lowBefore);
// Simulation Playback in a viewer embed: offered, never autoplayed, plays and stops; the drawing stays unchanged.
check('viewer: playback is offered and idle (no autoplay)', (await fLow.getAttribute('[data-testid=playback-bar]', 'data-mode')) === 'idle');
await fLow.click('[data-testid=playback-play]');
await fLow.waitForTimeout(600);
const embT = Number(await fLow.getAttribute('[data-testid=playback-time]', 'data-t'));
check('viewer: playback plays', (await fLow.getAttribute('[data-testid=playback-bar]', 'data-mode')) === 'playing' && embT > 0, `t = ${embT}`);
await fLow.click('[data-testid=playback-stop]');
check('viewer: playback stops; the drawing is unchanged', (await fLow.getAttribute('[data-testid=playback-bar]', 'data-mode')) === 'idle' && (await fLow.evaluate(() => JSON.stringify(window.__schematic.getState().doc))) === lowBefore);
const stored = await fLow.evaluate(() => Object.keys(localStorage).filter((k) => k.endsWith(':autosave')));
check('an embed writes no autosave', stored.length === 0, stored.join(' '));

// Interactive vs viewer controls (LED and switch).
const ctxD = await browser.newContext({ viewport: { width: 1200, height: 800 } });
const d = await newPage(ctxD);
const srcOf = (h) => h.match(/src="([^"]+)"/)[1].replace(/&amp;/g, '&');
await d.goto(srcOf(ledInteractive));
await d.waitForFunction(() => window.__schematic?.getState().doc.components.length > 0, null, { timeout: 30000 });
await d.click('[data-testid=sim-run]');
await d.waitForSelector('[data-testid=sim-panel]');
const swBefore = await d.evaluate(() => window.__schematic.getState().doc.components.filter((x) => x.config?.switchClosed !== undefined).map((x) => x.config.switchClosed));
await d.click('[data-testid=switch-toggle] >> nth=0');
await d.waitForTimeout(500);
const swAfter = await d.evaluate(() => window.__schematic.getState().doc.components.filter((x) => x.config?.switchClosed !== undefined).map((x) => x.config.switchClosed));
check('interactive: the switch can be operated', JSON.stringify(swBefore) !== JSON.stringify(swAfter));
await d.click('[data-testid=sim-run]');
await d.waitForTimeout(300);
await d.click('[data-testid=embed-reset]');
await d.waitForTimeout(700);
check('embed Reset returns to the embedded version', JSON.stringify(await d.evaluate(() => window.__schematic.getState().doc.components.filter((x) => x.config?.switchClosed !== undefined).map((x) => x.config.switchClosed))) === JSON.stringify(swBefore));
const [popup] = await Promise.all([d.waitForEvent('popup', { timeout: 10000 }).catch(() => null), d.click('[data-testid=embed-open]')]);
check('Open in Circuit Studio opens a shared copy in a new tab', !!popup && /#share=s1\./.test(popup.url()) && !/embed=1/.test(popup.url()));
await d.goto(srcOf(ledViewer));
await d.waitForFunction(() => window.__schematic?.getState().doc.components.length > 0, null, { timeout: 30000 });
await d.click('[data-testid=sim-run]');
await d.waitForSelector('[data-testid=sim-panel]');
check('viewer: the controls are disabled', await d.locator('[data-testid=sim-controls]').evaluate((e) => e.disabled));
await d.screenshot({ path: path.join(OUT, '05-embed-viewer.png') });

// Embed without a project, and with a damaged one.
await d.goto(`${BASE}?embed=1&mode=viewer`);
await d.waitForSelector('[data-testid=embed-error]', { timeout: 15000 });
check('an embed without a project says so', /no project/.test((await d.locator('[data-testid=embed-error]').textContent()) ?? ''));
await d.goto('about:blank');
await d.goto(`${BASE}?embed=1&mode=viewer#share=s1.AAAA`);
await d.waitForSelector('[data-testid=embed-error]', { timeout: 15000 });
const dmg = (await d.locator('[data-testid=embed-error]').textContent()) ?? '';
check('a damaged embed shows a readable error', /damaged|incomplete/.test(dmg), dmg.slice(0, 100));

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
