// V2.1.6 URL migration checks (/schematiclite/ → /eedraw/), Microsoft Edge via playwright-core.
// usage: node url-migration.mjs <origin> <outputDir> [suites]
//   <origin>  e.g. https://eimtechnology.com, or a local `wrangler dev` of deploy/eim (redirects)
//             or a static server with the OLD app at /schematiclite/ and the new one at /eedraw/
//             (storage).
//   suites    comma list, default redirects,share,embed:
//   - redirects: every old address answers 301 with the same subpath and query under /eedraw/,
//                no loop; the new app, its assets and the library manifest load; nothing else of
//                the website is captured.
//   - share:     a share link made by the app at /eedraw/ and rewritten to the OLD address
//                (/schematiclite/#share=…) opens the shared project at /eedraw/ (fragment kept).
//   - embed:     an OLD embed snippet (iframe src /schematiclite/?embed=1&mode=viewer…#share=…) on a
//                page of another origin (file://) shows the embed at /eedraw/, read-only.
//   - storage:   work saved by the OLD app (autosave, Interface Scale, My Library) is found by the
//                NEW app on the same origin (needs the old app at /schematiclite/).
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ORIGIN = (process.argv[2] ?? 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = path.resolve(process.argv[3] ?? 'output/url-migration');
const SUITES = (process.argv[4] ?? 'redirects,share,embed').split(',');
const NEW = `${ORIGIN}/eedraw/`;
const OLD = `${ORIGIN}/schematiclite/`;
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};

// ── HTTP redirects ──
if (SUITES.includes('redirects')) {
  const head = async (u) => {
    const r = await fetch(u, { redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0 (EEDraw URL migration check)' } });
    return { status: r.status, location: r.headers.get('location') ? new URL(r.headers.get('location'), u).href : null, type: r.headers.get('content-type') ?? '', powered: r.headers.get('x-powered-by') ?? '' };
  };
  const cases = [
    ['/schematiclite', '/eedraw/'],
    ['/schematiclite/', '/eedraw/'],
    ['/schematiclite/?embed=1&mode=viewer&show=schematic,playback', '/eedraw/?embed=1&mode=viewer&show=schematic,playback'],
    ['/schematiclite/?embed=1&mode=interactive', '/eedraw/?embed=1&mode=interactive'],
    ['/schematiclite/index.html?a=1&b=two', '/eedraw/index.html?a=1&b=two'],
    ['/schematiclite/library/manifest.json', '/eedraw/library/manifest.json'],
    ['/schematiclite/logoOnly.svg', '/eedraw/logoOnly.svg'],
  ];
  for (const [from, to] of cases) {
    const r = await head(ORIGIN + from);
    check(`301 ${from} → ${to}`, r.status === 301 && r.location === ORIGIN + to, `${r.status} ${r.location ?? ''}`);
  }
  // Follow the chain: one hop, then 200 (no loop).
  for (const from of ['/schematiclite/', '/schematiclite/?embed=1&mode=viewer']) {
    let u = ORIGIN + from;
    let hops = 0;
    let r = await head(u);
    while (r.status >= 300 && r.status < 400 && hops < 5) {
      u = r.location;
      hops++;
      r = await head(u);
    }
    check(`${from} ends at /eedraw/ with 200 after one redirect`, r.status === 200 && hops === 1 && u.startsWith(NEW), `${hops} hop(s), ${r.status} ${u}`);
  }
  const app = await fetch(NEW);
  const html = await app.text();
  check('/eedraw/ serves the app', app.status === 200 && /<div id="root">/.test(html));
  const bundle = html.match(/src="(\/eedraw\/assets\/index-[\w-]+\.js)"/)?.[1];
  check('asset paths are under /eedraw/', !!bundle && !/(src|href)="\/(?!eedraw\/)/.test(html), bundle ?? 'no bundle');
  if (bundle) {
    const a = await fetch(ORIGIN + bundle);
    check('the main bundle loads (200, JavaScript, cached for a year)', a.status === 200 && /javascript/.test(a.headers.get('content-type') ?? '') && /max-age=31536000/.test(a.headers.get('cache-control') ?? ''), `${a.status} ${a.headers.get('cache-control')}`);
  }
  const man = await fetch(`${NEW}library/manifest.json`);
  check('the Standard Library manifest loads', man.status === 200 && Array.isArray((await man.json()).symbols ?? []));
  const slash = await head(`${ORIGIN}/eedraw`);
  check('/eedraw adds the trailing slash', slash.status >= 301 && slash.status <= 308 && slash.location === NEW, `${slash.status} ${slash.location}`);
  const other = await head(`${ORIGIN}/schematiclite-other/`);
  check('a different path (/schematiclite-other/) is not redirected', other.status !== 301 || !/\/eedraw\//.test(other.location ?? ''), `${other.status}`);
}

// ── Browser checks ──
const needBrowser = SUITES.some((s) => s !== 'redirects');
if (needBrowser) {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const errors = [];
  const newPage = async (ctx) => {
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.accept());
    page.on('pageerror', (e) => errors.push(String(e)));
    return page;
  };
  const ready = (page) => page.waitForFunction(() => Object.keys(window.__schematic?.getState().officialLibrary ?? {}).length > 0, null, { timeout: 45000 });
  const noPickers = () => {
    delete window.showOpenFilePicker;
    delete window.showSaveFilePicker;
  };

  let link = null;
  let snippet = null;
  if (SUITES.includes('share') || SUITES.includes('embed')) {
    const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } });
    await ctx.addInitScript(noPickers);
    const a = await newPage(ctx);
    await a.goto(NEW);
    await ready(a);
    await a.waitForTimeout(600);
    await a.evaluate(() => window.__schematic.getState().markSaved());
    await a.click('[data-testid=more-menu]');
    await a.click('[data-testid=more-examples]');
    await a.click('[data-testid=example][data-id="rc-low-pass"] [data-testid=example-open]');
    await a.waitForTimeout(900);
    await a.evaluate(() => window.__schematic.getState().markSaved());
    await a.click('[data-testid=share]');
    await a.waitForFunction(() => document.querySelector('[data-testid=share-url]')?.value.includes('#share=s1.'), null, { timeout: 15000 });
    link = await a.inputValue('[data-testid=share-url]');
    check('new share links point to /eedraw/', link.startsWith(NEW), link.slice(0, 60));
    await a.click('[data-testid=share-tab-embed]');
    await a.click('[data-testid=embed-mode-viewer]');
    await a.waitForTimeout(500);
    snippet = await a.inputValue('[data-testid=embed-html]');
    check('new embed snippets point to /eedraw/', snippet.includes(`src="${NEW}?embed=1`), snippet.slice(0, 80));
    await ctx.close();
  }

  if (SUITES.includes('share') && link) {
    const legacy = link.replace(NEW, OLD);
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    await ctx.addInitScript(noPickers);
    const b = await newPage(ctx);
    await b.goto(legacy);
    await ready(b);
    await b.waitForFunction(() => window.__schematic.getState().doc.components.length > 0, null, { timeout: 30000 });
    const u = new URL(b.url());
    check('a legacy share link (/schematiclite/#share=…) opens at /eedraw/ with the fragment kept', u.pathname === '/eedraw/' && u.hash.startsWith('#share=s1.'), `${u.pathname}${u.hash.slice(0, 16)}…`);
    const n = await b.evaluate(() => window.__schematic.getState().doc.components.length);
    check('the shared project is opened', n > 0, `${n} components`);
    await b.screenshot({ path: path.join(OUT, 'legacy-share.png') });
    await ctx.close();
  }

  if (SUITES.includes('embed') && snippet) {
    const legacySnippet = snippet.replaceAll(NEW, OLD);
    const demo = path.join(OUT, 'legacy-embed.html');
    fs.writeFileSync(demo, `<!doctype html><meta charset="utf-8"><title>legacy embed</title><h1>Legacy embed</h1>${legacySnippet.replaceAll('&amp;', '&amp;')}`);
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
    const c = await newPage(ctx);
    await c.goto(pathToFileURL(demo).href);
    let frame = null;
    for (let i = 0; i < 60 && !frame; i++) {
      frame = c.frames().find((f) => f.url().includes('embed=1') && f.url().includes('/eedraw/'));
      if (!frame) await c.waitForTimeout(500);
    }
    check('a legacy embed iframe (/schematiclite/?embed=1…) loads the embed at /eedraw/', !!frame, frame?.url().slice(0, 90) ?? c.frames().map((f) => f.url().slice(0, 60)).join(' | '));
    if (frame) {
      await frame.waitForSelector('[data-testid=embed-bar]', { timeout: 45000 });
      check('the embed bar is shown (viewer mode)', await frame.locator('[data-testid=embed-bar]').isVisible());
      const fu = new URL(frame.url());
      check('the embed keeps its query and fragment', fu.searchParams.get('mode') === 'viewer' && fu.hash.startsWith('#share=s1.'));
      await frame.waitForFunction(() => window.__schematic?.getState().doc.components.length > 0, null, { timeout: 30000 });
      check('the embedded project is drawn', (await frame.evaluate(() => window.__schematic.getState().doc.components.length)) > 0);
    }
    await c.screenshot({ path: path.join(OUT, 'legacy-embed.png') });
    await ctx.close();
  }

  if (SUITES.includes('storage')) {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    await ctx.addInitScript(noPickers);
    const o = await newPage(ctx);
    await o.goto(OLD);
    await ready(o);
    await o.waitForTimeout(600);
    // Work in the old app: a drawing (autosaved), an Interface Scale choice and a My Library symbol.
    await o.evaluate(() => {
      const s = window.__schematic.getState();
      s.commit({ ...s.doc, texts: [...s.doc.texts, { id: 'old-work', kind: 'text', x: 120, y: 120, text: 'Saved by the old /schematiclite/ app', size: 14, rotation: 0 }] });
      localStorage.setItem('schematic-lite:ui-scale', '1.25'); // as the More menu stores Large (125 %)
    });
    // A real definition (the official resistor) saved under a My Library id, as "Save to My Library" stores it.
    await o.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const base = window.__schematic.getState().placeSym('resistor');
          const sym = { ...base, id: 'my-migration-check', name: 'Migration Check' };
          delete sym.official;
          delete sym.library;
          const req = indexedDB.open('schematic-lite', 1);
          req.onupgradeneeded = () => req.result.createObjectStore('symbols', { keyPath: 'id' });
          req.onsuccess = () => {
            const db = req.result;
            const t = db.transaction('symbols', 'readwrite');
            t.objectStore('symbols').put(JSON.parse(JSON.stringify(sym)));
            t.oncomplete = () => (db.close(), resolve(null));
            t.onerror = () => reject(t.error);
          };
          req.onerror = () => reject(req.error);
        }),
    );
    await o.waitForTimeout(2000);
    const oldKeys = await o.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('schematic-lite:')).sort());
    check('the old app wrote its autosave', oldKeys.includes('schematic-lite:autosave'), oldKeys.join(', '));
    await o.close();

    const n = await newPage(ctx);
    await n.goto(NEW);
    await ready(n);
    await n.waitForTimeout(1500);
    const got = await n.evaluate(() => {
      const s = window.__schematic.getState();
      return {
        text: s.doc.texts.some((t) => t.text === 'Saved by the old /schematiclite/ app'),
        mine: !!s.customLibrary['my-migration-check'],
        ui: getComputedStyle(document.documentElement).getPropertyValue('--ui').trim(),
        keys: Object.keys(localStorage).filter((k) => k.startsWith('schematic-lite:')).sort(),
      };
    });
    check('the new app at /eedraw/ restores the autosaved drawing', got.text);
    check('My Library symbols saved by the old app are there', got.mine);
    // Viewport 1400 px → automatic base 1, so --ui is exactly the user's 125 %.
    check('the Interface Scale preference is kept', Number(got.ui) === 1.25, `--ui ${got.ui}`);
    check('the storage keys are unchanged (schematic-lite:*)', oldKeys.every((k) => got.keys.includes(k)), got.keys.join(', '));
    await n.screenshot({ path: path.join(OUT, 'storage-new-app.png') });
    await ctx.close();
  }

  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ origin: ORIGIN, suites: SUITES, results }, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
