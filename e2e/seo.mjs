// Search metadata, sitemap and crawlability of the official address (V2.1.7), Microsoft Edge via
// playwright-core. Read-only: it only fetches pages.
// usage: node seo.mjs <origin> <outputDir> [pagesUrl]
//   <origin>    e.g. https://eimtechnology.com (or a local `wrangler dev` of deploy/eim)
//   [pagesUrl]  optional mirror (GitHub Pages) whose canonical must name the official address
// Checks: title, description, canonical, Open Graph / Twitter, SoftwareApplication JSON-LD (no
// ratings or reviews), no noindex, Googlebot user agent served, sitemap (200, well-formed XML,
// only the canonical address), robots.txt allows /eedraw/, old /schematiclite/ = 301, share image,
// the rendered application keeps the metadata.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const ORIGIN = (process.argv[2] ?? 'https://eimtechnology.com').replace(/\/$/, '');
const OUT = path.resolve(process.argv[3] ?? 'output/seo');
const PAGES = process.argv[4];
const OFFICIAL = 'https://eimtechnology.com/eedraw/';
const APP = `${ORIGIN}/eedraw/`;
const TITLE = 'EEDraw – Free Online Circuit Simulator & Schematic Editor | EIM Technology';
const DESCRIPTION =
  'Design, draw and simulate electronic circuits online with EEDraw by EIM Technology. Explore schematics, interactive breadboards, virtual instruments and hands-on electronics education.';
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0';
const GOOGLEBOT_UA = 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};
const get = (u, ua = BROWSER_UA, redirect = 'follow') => fetch(u, { redirect, headers: { 'user-agent': ua } });

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage();
/** Parse the head of an HTML text with the browser's own parser (no rendering, no scripts). */
const headOf = (html) =>
  page.evaluate((h) => {
    const d = new DOMParser().parseFromString(h, 'text/html');
    const meta = (k) => d.querySelector(`meta[name="${k}"], meta[property="${k}"]`)?.getAttribute('content') ?? null;
    return {
      title: d.title,
      description: meta('description'),
      robots: meta('robots'),
      canonical: [...d.querySelectorAll('link[rel="canonical"]')].map((l) => l.getAttribute('href')),
      og: Object.fromEntries(['og:type', 'og:site_name', 'og:title', 'og:description', 'og:url', 'og:image', 'og:image:width', 'og:image:height', 'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image'].map((k) => [k, meta(k)])),
      jsonld: [...d.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent),
      noscript: d.querySelector('noscript')?.textContent ?? '',
    };
  }, html);

// ── The page as served ──
const res = await get(APP);
const html = await res.text();
check('/eedraw/ answers 200 HTML', res.status === 200 && /text\/html/.test(res.headers.get('content-type') ?? ''), `${res.status} ${res.headers.get('content-type')}`);
check('no X-Robots-Tag noindex header', !/noindex/i.test(res.headers.get('x-robots-tag') ?? ''), res.headers.get('x-robots-tag') ?? 'none');
const h = await headOf(html);
check('title', h.title === TITLE, h.title);
check('meta description', h.description === DESCRIPTION, `${h.description?.length} characters`);
check('no robots noindex meta', !/noindex/i.test(h.robots ?? ''), h.robots ?? 'none');
check('exactly one canonical, the official address', h.canonical.length === 1 && h.canonical[0] === OFFICIAL, h.canonical.join(' '));
check('Open Graph: type, site name, title, description, url', h.og['og:type'] === 'website' && h.og['og:site_name'] === 'EEDraw by EIM Technology' && h.og['og:title'] === TITLE && h.og['og:description'] === DESCRIPTION && h.og['og:url'] === OFFICIAL);
check('Open Graph image 1200 × 630 declared', h.og['og:image'] === `${OFFICIAL}og-image.png` && h.og['og:image:width'] === '1200' && h.og['og:image:height'] === '630');
check('Twitter card', h.og['twitter:card'] === 'summary_large_image' && h.og['twitter:title'] === TITLE && h.og['twitter:image'] === `${OFFICIAL}og-image.png`);
let ld = null;
try {
  ld = JSON.parse(h.jsonld[0] ?? '');
} catch {
  /* reported below */
}
check('one JSON-LD block that parses', h.jsonld.length === 1 && !!ld);
if (ld) {
  check('SoftwareApplication: name, url, category, OS, free offer, publisher', ld['@context'] === 'https://schema.org' && ld['@type'] === 'SoftwareApplication' && ld.name === 'EEDraw' && ld.url === OFFICIAL && ld.applicationCategory === 'EducationalApplication' && !!ld.operatingSystem && ld.offers?.price === '0' && ld.publisher?.name === 'EIM Technology');
  const text = JSON.stringify(ld);
  check('no ratings or reviews in the structured data', !/aggregateRating|"review|ratingValue|reviewCount/i.test(text));
  check('every URL in the structured data is on the official address', [ld.url, ld.image, ld.screenshot, ld.publisher?.logo].every((u) => typeof u === 'string' && u.startsWith(OFFICIAL)));
}
check('a readable description without JavaScript (noscript)', /EEDraw by EIM Technology/.test(h.noscript) && h.noscript.includes(DESCRIPTION));

// ── Googlebot ──
const gb = await get(APP, GOOGLEBOT_UA);
const gbHtml = await gb.text();
check('Googlebot user agent gets the same page (200, same canonical)', gb.status === 200 && gbHtml.includes(`<link rel="canonical" href="${OFFICIAL}"`), `${gb.status}`);

// ── Share image ──
const img = await get(`${APP}og-image.png`);
const buf = Buffer.from(await img.arrayBuffer());
const isPng = buf.subarray(1, 4).toString() === 'PNG';
check('share image: 200 PNG 1200 × 630', img.status === 200 && isPng && buf.readUInt32BE(16) === 1200 && buf.readUInt32BE(20) === 630, `${img.status} ${isPng ? `${buf.readUInt32BE(16)}×${buf.readUInt32BE(20)}` : 'not PNG'}`);

// ── Sitemap ──
const sm = await get(`${APP}sitemap.xml`);
const smText = await sm.text();
check('sitemap answers 200 with an XML type', sm.status === 200 && /xml/.test(sm.headers.get('content-type') ?? ''), `${sm.status} ${sm.headers.get('content-type')}`);
const parsed = await page.evaluate((t) => {
  const d = new DOMParser().parseFromString(t, 'application/xml');
  const err = d.querySelector('parsererror');
  const root = d.documentElement;
  return { error: err?.textContent ?? null, root: root.localName, ns: root.namespaceURI, locs: [...d.getElementsByTagName('loc')].map((l) => l.textContent), lastmod: [...d.getElementsByTagName('lastmod')].map((l) => l.textContent) };
}, smText);
check('sitemap is well-formed XML (urlset, sitemaps.org namespace)', !parsed.error && parsed.root === 'urlset' && parsed.ns === 'http://www.sitemaps.org/schemas/sitemap/0.9', parsed.error ?? '');
check('sitemap lists exactly the official address', parsed.locs.length === 1 && parsed.locs[0] === OFFICIAL, parsed.locs.join(' '));
check('sitemap lastmod is a W3C date', parsed.lastmod.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)), parsed.lastmod.join(' '));
check('sitemap never lists /schematiclite/', !/schematiclite/.test(smText));

// ── robots.txt ──
const rb = await get(`${ORIGIN}/robots.txt`);
const rbText = rb.status === 200 ? await rb.text() : '';
// Group for * (or Googlebot): a Disallow that is a prefix of /eedraw/ blocks it.
const blocked = (() => {
  let applies = false;
  let lastWasAgent = false;
  for (const raw of rbText.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const [k, v] = [m[1].toLowerCase(), m[2].trim()];
    if (k === 'user-agent') {
      if (!lastWasAgent) applies = false;
      applies = applies || v === '*' || /googlebot/i.test(v);
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (applies && k === 'disallow' && v && '/eedraw/'.startsWith(v.replace(/\*$/, ''))) return v;
  }
  return null;
})();
if (ORIGIN.startsWith('https://')) {
  check('robots.txt answers 200', rb.status === 200, `${rb.status}`);
  check('robots.txt does not block /eedraw/ (all agents, Googlebot)', rb.status === 200 && !blocked, blocked ?? 'allowed');
  const listed = /^sitemap:\s*https:\/\/eimtechnology\.com\/eedraw\/sitemap\.xml\s*$/im.test(rbText);
  console.log(`INFO  robots.txt lists the EEDraw sitemap: ${listed ? 'yes' : 'no (submit it in Search Console; see the runbook)'}`);
}

// ── Old address ──
const old = await get(`${ORIGIN}/schematiclite/`, BROWSER_UA, 'manual');
check('old /schematiclite/ is a 301 to /eedraw/ (never indexable)', old.status === 301 && new URL(old.headers.get('location') ?? '', ORIGIN).href === APP, `${old.status} ${old.headers.get('location')}`);

// ── Rendered application ──
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(APP);
await page.waitForFunction(() => Object.keys(window.__schematic?.getState().officialLibrary ?? {}).length > 0, null, { timeout: 45000 });
await page.waitForTimeout(1000);
const rendered = await page.evaluate(() => ({
  title: document.title,
  canonical: document.querySelector('link[rel="canonical"]')?.href,
  text: document.body.innerText.slice(0, 2000),
}));
check('rendered application keeps title and canonical', rendered.title === TITLE && rendered.canonical === OFFICIAL, rendered.title);
check('rendered application shows the EEDraw / EIM Technology branding', /EEDraw/.test(rendered.text) && /EIM Technology/.test(rendered.text));
await page.screenshot({ path: path.join(OUT, 'rendered.png') });
check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));

if (PAGES) {
  const p = await get(PAGES);
  const ph = await headOf(await p.text());
  check('mirror names the official address as canonical', p.status === 200 && ph.canonical[0] === OFFICIAL, `${p.status} ${ph.canonical.join(' ')}`);
}

await browser.close();
const failed = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ origin: ORIGIN, results }, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
