/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Production builds are served from GitHub Pages at https://terback.github.io/EIM-Schematic-Lite/,
// so assets need that sub-path. `npm run dev` keeps serving from `/`. For a root-domain host
// (e.g. Cloudflare Pages) build with `npx tsc -b && npx vite build --base=/`.
const PAGES_BASE = '/EIM-Schematic-Lite/';

export default defineConfig(({ command, isPreview }) => ({
  // `vite preview` reports command 'serve' too: give it the Pages base so it mirrors production.
  base: command === 'build' || isPreview ? PAGES_BASE : '/',
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
  },
}));
