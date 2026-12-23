/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Node globals used below (the project has no @types/node).
declare const process: { cwd(): string; env: Record<string, string | undefined> };

// Production builds are served from GitHub Pages at https://terback.github.io/EIM-Schematic-Lite/,
// so assets need that sub-path. `npm run dev` keeps serving from `/`. For a root-domain host
// (e.g. Cloudflare Pages) build with `npx tsc -b && npx vite build --base=/`.
const PAGES_BASE = '/EIM-Schematic-Lite/';

// The ONE official address of the application. Every build (EIM website, GitHub Pages, local)
// names it as canonical, so search engines index only this address; old /schematiclite/ URLs
// answer 301 there. Independent of VITE_PUBLIC_URL (share / embed links).
const CANONICAL_URL = 'https://eimtechnology.com/eedraw/';

/**
 * Product name and search metadata in index.html, from the same settings as src/brand.ts
 * (VITE_PRODUCT_NAME). Metadata states only facts about the product: no ratings or reviews.
 */
function brandHtml(mode: string): Plugin {
  const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env };
  const name = env.VITE_PRODUCT_NAME?.trim() || 'EEDraw';
  const canonical = env.VITE_CANONICAL_URL?.trim() || CANONICAL_URL;
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  // The title is the same text as PAGE_TITLE in src/brand.ts.
  const title = `${name} – Free Online Circuit Simulator & Schematic Editor | EIM Technology`;
  const description = `Design, draw and simulate electronic circuits online with ${name} by EIM Technology. Explore schematics, interactive breadboards, virtual instruments and hands-on electronics education.`;
  const image = `${canonical}og-image.png`;
  const features = [
    'Schematic editor with KiCad-style keyboard controls',
    'Interactive breadboard building with physical parts',
    'DC and transient circuit simulation with probes and a waveform viewer',
    'Virtual EIM instruments: MEGO power supply, VEGO multimeter, Zoolark generator and oscilloscope',
    'Schematic-to-breadboard comparison',
    'Example circuits with explanations',
    'Lesson Recorder for this browser tab',
    'Share links and embeds',
    'PNG and SVG export',
  ];
  const app = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name,
    alternateName: 'EIM Schematic Lite',
    url: canonical,
    description,
    applicationCategory: 'EducationalApplication',
    applicationSubCategory: 'Circuit simulator and schematic editor',
    operatingSystem: 'Any (runs in a web browser)',
    browserRequirements: 'Requires JavaScript and a current web browser',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    image,
    screenshot: image,
    featureList: features,
    inLanguage: 'en',
    publisher: { '@type': 'Organization', name: 'EIM Technology', url: 'https://eimtechnology.com/', logo: `${canonical}logoOnly.png` },
  };
  // JSON inside <script>: escape "<" so no text can close the element.
  const jsonLd = JSON.stringify(app).replace(/</g, '\\u003c');
  const head = [
    `<link rel="canonical" href="${esc(canonical)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${esc(name)} by EIM Technology" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:url" content="${esc(canonical)}" />`,
    `<meta property="og:image" content="${esc(image)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${esc(name)} editor with a schematic, a breadboard build, EIM instruments and an explanation panel" />`,
    `<meta property="og:locale" content="en_US" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(title)}" />`,
    `<meta name="twitter:description" content="${esc(description)}" />`,
    `<meta name="twitter:image" content="${esc(image)}" />`,
    `<script type="application/ld+json">${jsonLd}</script>`,
  ].join('\n    ');
  // Shown only without JavaScript (the application itself needs it): a readable description.
  const noscript = `<noscript>
      <h1>${esc(name)} by EIM Technology</h1>
      <p>${esc(description)}</p>
      <ul>${features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
      <p>${esc(name)} runs in your web browser and needs JavaScript. Please enable JavaScript to use it: <a href="${esc(canonical)}">${esc(canonical)}</a></p>
    </noscript>`;
  return {
    name: 'brand-html',
    transformIndexHtml: (html) =>
      html
        .replaceAll('%VITE_APP_TITLE%', esc(title))
        .replaceAll('%VITE_APP_NAME%', esc(name))
        .replaceAll('%VITE_APP_DESCRIPTION%', esc(description))
        .replace('<!--%VITE_SEO_HEAD%-->', head)
        .replace('<!--%VITE_NOSCRIPT%-->', noscript),
  };
}

export default defineConfig(({ command, isPreview, mode }) => ({
  // `vite preview` reports command 'serve' too: give it the Pages base so it mirrors production.
  base: command === 'build' || isPreview ? PAGES_BASE : '/',
  plugins: [react(), tailwindcss(), brandHtml(mode)],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
  },
}));
