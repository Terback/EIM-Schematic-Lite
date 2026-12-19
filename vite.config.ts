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

/** Product name in index.html, from the same settings as src/brand.ts (VITE_PRODUCT_NAME / _STAGE). */
function brandHtml(mode: string): Plugin {
  const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env };
  const name = env.VITE_PRODUCT_NAME?.trim() || 'EIM Circuit Studio';
  const stage = env.VITE_PRODUCT_STAGE === undefined ? 'Beta' : env.VITE_PRODUCT_STAGE.trim();
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  return {
    name: 'brand-html',
    transformIndexHtml: (html) => html.replaceAll('%VITE_APP_TITLE%', esc(stage ? `${name} (${stage})` : name)).replaceAll('%VITE_APP_NAME%', esc(name)),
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
