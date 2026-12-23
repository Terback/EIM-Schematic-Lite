// Assemble the EIM website upload folder from a Vite build made with --base=/eedraw/.
//
//   node deploy/eim/assemble.mjs <vite outDir> <site dir>
//
// <site dir>/eedraw/         the app (everything from the build except its _headers) + sitemap.xml
// <site dir>/_headers         deploy/eim/_headers   (Workers read these only at the root)
// <site dir>/_redirects       deploy/eim/_redirects (incl. the permanent /schematiclite/ → /eedraw/ redirect)
//
// Fails when the build was not made for /eedraw/, so a GitHub Pages build can never be
// uploaded to the website by mistake. Writes `bundle=<assets/index-*.js>` to $GITHUB_OUTPUT.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = '/eedraw/';
const here = path.dirname(fileURLToPath(import.meta.url));
const [src, out] = process.argv.slice(2).map((p) => p && path.resolve(p));
const fail = (m) => {
  console.error(`assemble: ${m}`);
  process.exit(1);
};
if (!src || !out) fail('usage: node deploy/eim/assemble.mjs <vite outDir> <site dir>');
const index = path.join(src, 'index.html');
if (!fs.existsSync(index)) fail(`no index.html in ${src}`);
const html = fs.readFileSync(index, 'utf8');
const bundle = html.match(/\/eedraw\/(assets\/index-[\w-]+\.js)/)?.[1];
if (!bundle) fail(`${index} was not built with --base=${BASE}`);
if (/(src|href)="\/(?!eedraw\/)/.test(html)) fail(`${index} references files outside ${BASE}`);

fs.rmSync(out, { recursive: true, force: true });
const app = path.join(out, 'eedraw');
fs.cpSync(src, app, { recursive: true, filter: (f) => !['_headers', '_redirects'].includes(path.relative(src, f)) });
for (const f of ['_headers', '_redirects']) fs.copyFileSync(path.join(here, f), path.join(out, f));

// XML sitemap for search engines: https://eimtechnology.com/eedraw/sitemap.xml (the WordPress /
// Yoast sitemaps cannot list a page they do not host). It lists only the canonical address the
// build names (old /schematiclite/ URLs are redirects, never listed); lastmod = the deploy date.
// Releases before V2.1.7 (a rollback) have no canonical link: use the official address then.
const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1] ?? `https://eimtechnology.com${BASE}`;
if (!new URL(canonical).pathname.startsWith(BASE)) fail(`${index} names a canonical URL outside ${BASE}: ${canonical}`);
const lastmod = process.env.SITEMAP_LASTMOD ?? new Date().toISOString().slice(0, 10);
fs.writeFileSync(
  path.join(app, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>${canonical}</loc>\n    <lastmod>${lastmod}</lastmod>\n  </url>\n</urlset>\n`,
);

let files = 0;
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : files++));
walk(out);
console.log(`assemble: ${files} files in ${out} (app under ${BASE}, bundle ${bundle})`);
if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `bundle=${bundle}\n`);
