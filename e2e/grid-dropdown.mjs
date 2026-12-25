// V2.1.9: the status bar Grid dropdown. The status bar clips its content (one line, overflow
// hidden), so the panel used to be cut off entirely and clicking "Grid 10" showed nothing. The
// panel is now drawn in a portal at the Interface Scale and opens upward above its button.
// Checks: visible and fully inside the window, above the button, on top (hit tests at its
// corners and on every control), for viewport sizes × browser zoom (emulated as CSS viewport +
// device pixel ratio, as Chromium sizes a zoomed page) × Interface Scale; then every option,
// Snap in both directions (through the cursor read-out), closing, and the other status bar items.
// usage: node e2e/grid-dropdown.mjs <base url> <out dir> [quick]
import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const BASE = process.argv[2] ?? 'http://localhost:4173/EIM-Schematic-Lite/';
const OUT = process.argv[3] ?? 'e2e-out/grid-dropdown';
const QUICK = process.argv[4] === 'quick';
fs.mkdirSync(OUT, { recursive: true });
let pass = 0;
let fail = 0;
const check = (name, ok, extra = '') => {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
};

// Window sizes in device px with a browser zoom: CSS viewport = device / zoom, DPR = zoom.
const DISPLAYS = [
  { name: '1366x768 100%', w: 1366, h: 768, zoom: 1 },
  { name: '1920x1080 100%', w: 1920, h: 1080, zoom: 1 },
  { name: '1920x1080 150%', w: 1920, h: 1080, zoom: 1.5 },
  { name: '1920x1080 200%', w: 1920, h: 1080, zoom: 2 },
  { name: '2560x1440 125%', w: 2560, h: 1440, zoom: 1.25 },
  { name: '1280x600 90%', w: 1280, h: 600, zoom: 0.9 },
  { name: '1024x640 100%', w: 1024, h: 640, zoom: 1 },
];
const SCALES = [0.8, 1, 1.5, 2]; // Interface Scale (More menu): 80 %, 100 %, 150 %, 200 %
const PANEL = '[data-testid=grid-settings]';
const BTN = '[data-testid=grid-settings-btn]';

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const errors = [];

async function openPage(d, scale) {
  const ctx = await browser.newContext({ viewport: { width: Math.round(d.w / d.zoom), height: Math.round(d.h / d.zoom) }, deviceScaleFactor: d.zoom });
  await ctx.addInitScript((s) => {
    if (!sessionStorage.getItem('grid-test')) {
      localStorage.clear();
      if (s !== 1) localStorage.setItem('schematic-lite:ui-scale', String(s));
      sessionStorage.setItem('grid-test', '1');
    }
  }, scale);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForFunction(() => Object.keys(window.__schematic?.getState().officialLibrary ?? {}).length > 0, null, { timeout: 30000 });
  await page.waitForTimeout(600);
  return { ctx, page };
}

/** Geometry and hit tests of the open panel, in the page. */
const inspect = (page) =>
  page.evaluate(
    ({ PANEL, BTN }) => {
      const p = document.querySelector(PANEL);
      const b = document.querySelector(BTN);
      if (!p || !b) return { open: !!p };
      const r = p.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      const inside = (x, y) => p.contains(document.elementFromPoint(x, y));
      // Probe just inside the rounded corners (radius in interface units × the effective zoom).
      const z = r.width / p.offsetWidth;
      const m = (parseFloat(getComputedStyle(p).borderTopLeftRadius) || 0) * z + 3;
      const corners = [
        [r.left + m, r.top + m],
        [r.right - m, r.top + m],
        [r.left + m, r.bottom - m],
        [r.right - m, r.bottom - m],
        [(r.left + r.right) / 2, (r.top + r.bottom) / 2],
      ];
      let clipped = false;
      for (let a = p.parentElement; a && a !== document.body; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (cs.overflow !== 'visible' || cs.overflowY !== 'visible') clipped = true;
      }
      return {
        open: true,
        r: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height },
        btnTop: br.top,
        btnLeft: br.left,
        vw: innerWidth,
        vh: innerHeight,
        cornersHit: corners.every(([x, y]) => inside(x, y)),
        inFooter: !!p.closest('footer'),
        clipped,
        scrolls: p.scrollHeight > p.clientHeight + 1,
        visible: getComputedStyle(p).visibility === 'visible' && r.width > 100 && r.height > 60,
      };
    },
    { PANEL, BTN },
  );

/** Every control of the panel is reachable: scrolled into view (the panel scrolls when short) and on top. */
const controlsHit = (page) =>
  page.evaluate((PANEL) => {
    const p = document.querySelector(PANEL);
    const ctl = [...p.querySelectorAll('input, button')];
    const bad = [];
    for (const c of ctl) {
      c.scrollIntoView({ block: 'nearest' });
      const r = c.getBoundingClientRect();
      const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!(e === c || c.contains(e) || (e && e.tagName === 'LABEL' && e.contains(c)))) bad.push(c.getAttribute('aria-label') || c.textContent || c.type);
    }
    p.scrollTop = 0;
    return { count: ctl.length, bad };
  }, PANEL);

// 1. Geometry over the display × Interface Scale matrix.
const displays = QUICK ? [DISPLAYS[1], DISPLAYS[3]] : DISPLAYS;
const scales = QUICK ? [1, 2] : SCALES;
for (const d of displays) {
  for (const s of scales) {
    const { ctx, page } = await openPage(d, s);
    const tag = `${d.name}, Interface ${Math.round(s * 100)}%`;
    const btnVisible = await page.locator(BTN).isVisible();
    if (!btnVisible) {
      check(`${tag}: Grid button visible in the status bar`, false);
      await ctx.close();
      continue;
    }
    await page.click(BTN);
    await page.waitForTimeout(150);
    const g = await inspect(page);
    const fits = g.open && g.r && g.r.left >= 0 && g.r.top >= 0 && g.r.right <= g.vw + 0.5 && g.r.bottom <= g.vh + 0.5;
    check(
      `${tag}: panel opens upward, fully visible and on top`,
      g.open && g.visible && fits && g.r.bottom <= g.btnTop + 0.5 && g.cornersHit && !g.inFooter && !g.clipped,
      g.r ? `panel ${Math.round(g.r.left)},${Math.round(g.r.top)}–${Math.round(g.r.right)},${Math.round(g.r.bottom)} in ${g.vw}x${g.vh}, button top ${Math.round(g.btnTop)}${g.scrolls ? ', scrolls' : ''}` : 'no panel',
    );
    const c = await controlsHit(page);
    check(`${tag}: all ${c.count} controls reachable`, c.count >= 10 && c.bad.length === 0, c.bad.join(', '));
    if ((d === DISPLAYS[1] || d === DISPLAYS[3] || d === DISPLAYS[5]) && (s === 1 || s === 2))
      await page.screenshot({ path: path.join(OUT, `grid-${d.name.replace(/\W+/g, '_')}-ui${Math.round(s * 100)}.png`) });
    await ctx.close();
  }
}

// 2. Behaviour at the default display.
{
  const { ctx, page } = await openPage(DISPLAYS[1], 1);
  const st = () => page.evaluate(() => window.__schematic.getState().settings);
  const btnText = () => page.textContent(BTN);
  const open = async () => {
    if (!(await page.locator(PANEL).count())) await page.click(BTN);
    await page.waitForSelector(PANEL);
  };
  const before = await st();
  check('default grid is 10, snap on, grid shown', before.gridSize === 10 && before.snap === true && before.gridVisible === true, JSON.stringify(before));
  check('button reads "Grid 10" and reports closed', /Grid 10/.test(await btnText()) && (await page.getAttribute(BTN, 'aria-expanded')) === 'false');
  await open();
  check('button reports the panel open', (await page.getAttribute(BTN, 'aria-expanded')) === 'true');
  check('panel is drawn at the Interface Scale (ui-zoom)', await page.$eval(PANEL, (p) => p.classList.contains('ui-zoom') && getComputedStyle(p).position === 'fixed'));

  for (const g of [5, 10, 20, 25, 50]) {
    await page.locator(`${PANEL} button`, { hasText: new RegExp(`^${g}$`) }).click();
    const s = await st();
    check(`preset ${g}: store and button updated, panel stays open`, s.gridSize === g && new RegExp(`Grid ${g}\\b`).test(await btnText()) && (await page.locator(PANEL).count()) === 1);
  }
  const custom = page.locator(`${PANEL} input[aria-label="Custom grid spacing"]`);
  await custom.fill('15');
  await custom.press('Enter');
  check('custom spacing 15 applied', (await st()).gridSize === 15 && /Grid 15/.test(await btnText()));
  await custom.fill('500');
  await custom.press('Enter');
  check('out-of-range custom spacing 500 rejected, value restored', (await st()).gridSize === 15 && (await custom.inputValue()) === '15');

  await page.click(`${PANEL} [data-testid=grid-show]`);
  check('Show grid off: store + "(hidden)" on the button', (await st()).gridVisible === false && /hidden/.test(await btnText()));
  const g2 = await inspect(page);
  check('panel still fully visible after the button text grows', g2.open && g2.cornersHit && g2.r.bottom <= g2.btnTop + 0.5);
  await page.click(`${PANEL} [data-testid=grid-show]`);
  check('Show grid on again', (await st()).gridVisible === true && !/hidden/.test(await btnText()));

  await page.locator(`${PANEL} button`, { hasText: /^Lines$/ }).click();
  check('style Lines', (await st()).gridStyle === 'lines');
  await page.locator(`${PANEL} button`, { hasText: /^Dots$/ }).click();
  check('style Dots', (await st()).gridStyle === 'dots');
  await page.$eval(`${PANEL} input[aria-label="Grid opacity"]`, (el) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(el, '40');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  check('opacity 40 %', Math.abs((await st()).gridOpacity - 0.4) < 1e-9);

  // Snap: panel checkbox and status bar button control the same setting, both ways.
  const snapBtn = page.locator('footer button', { hasText: /^Snap (on|off)$/ });
  await page.click(`${PANEL} [data-testid=grid-snap]`);
  check('panel Snap off → store + status bar "Snap off"', (await st()).snap === false && (await snapBtn.textContent()) === 'Snap off');
  await snapBtn.click(); // also closes the panel (outside click)
  check('status bar Snap on → store', (await st()).snap === true && (await snapBtn.textContent()) === 'Snap on');
  check('clicking outside the panel closed it', (await page.locator(PANEL).count()) === 0);
  await open();
  check('panel checkbox follows the status bar Snap', await page.isChecked(`${PANEL} [data-testid=grid-snap]`));

  // Snap behaviour: with the select tool the cursor read-out is the snapped point.
  await page.locator(`${PANEL} button`, { hasText: /^25$/ }).click();
  await page.keyboard.press('Escape');
  check('Escape closes the panel', (await page.locator(PANEL).count()) === 0);
  const canvas = await page.locator('[data-testid=canvas], main svg').first().boundingBox();
  const readout = async (dx, dy) => {
    await page.mouse.move(canvas.x + canvas.width / 2 + dx, canvas.y + canvas.height / 2 + dy);
    await page.waitForTimeout(60);
    const c = await page.evaluate(() => window.__schematic.getState().cursor);
    const t = await page.locator('footer span', { hasText: /^X -?[\d.]+ Y -?[\d.]+$/ }).textContent();
    return { c, t };
  };
  const pts = [[7, 3], [13, 31], [-19, 8], [41, -22]];
  let onGrid = true;
  for (const [dx, dy] of pts) {
    const { c, t } = await readout(dx, dy);
    if (c.x % 25 !== 0 || c.y % 25 !== 0 || t !== `X ${c.x} Y ${c.y}`) onGrid = false;
  }
  check('Snap on, grid 25: cursor snaps to multiples of 25', onGrid);
  await snapBtn.click();
  let off = false;
  for (const [dx, dy] of pts) {
    const { c } = await readout(dx, dy);
    if (c.x % 25 !== 0 || c.y % 25 !== 0) off = true;
  }
  check('Snap off: cursor follows the pointer off the grid', off);
  await snapBtn.click();

  // Toggle by the button; closes with a second click.
  await page.click(BTN);
  check('button opens', (await page.locator(PANEL).count()) === 1);
  await page.click(BTN);
  check('second click on the button closes', (await page.locator(PANEL).count()) === 0);

  // Other status bar items keep working and have no popup of their own.
  const footer = await page.evaluate(() => {
    const f = document.querySelector('footer');
    return { buttons: [...f.querySelectorAll('button')].map((b) => b.textContent.trim()), popups: f.querySelectorAll('[class*="absolute"]').length };
  });
  check('status bar: no other popup inside the clipping bar', footer.popups === 0, footer.buttons.join(' | '));

  // Settings are preferences, not the project: no undo step, no document change.
  const hist = await page.evaluate(() => ({ past: window.__schematic.getState().past.length, dirty: window.__schematic.getState().dirty }));
  check('grid changes add no undo step and do not dirty the project', hist.past === 0 && !hist.dirty, JSON.stringify(hist));

  // Live Interface Scale change while open: the panel is re-placed.
  await page.click(BTN);
  await page.click('[data-testid=more-menu]');
  await page.click('[data-testid=ui-scale-150]');
  await page.keyboard.press('Escape');
  await page.click(BTN);
  if (!(await page.locator(PANEL).count())) await page.click(BTN);
  const g3 = await inspect(page);
  check('after switching to 150 % the panel is still fully visible above the button', g3.open && g3.cornersHit && g3.r.bottom <= g3.btnTop + 0.5 && g3.r.top >= 0);
  await page.setViewportSize({ width: 1100, height: 520 });
  await page.waitForTimeout(200);
  const g4 = await inspect(page);
  check('window resized while open: panel re-placed inside the window', g4.open && g4.cornersHit && g4.r.top >= 0 && g4.r.right <= g4.vw + 0.5 && g4.r.bottom <= g4.btnTop + 0.5, g4.r ? `${Math.round(g4.r.top)}..${Math.round(g4.r.bottom)} / ${g4.vh}` : '');
  await page.screenshot({ path: path.join(OUT, 'grid-resized-ui150.png') });
  await ctx.close();
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
