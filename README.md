# EIM Schematic Lite

<img src="public/logoOnly.svg" alt="EIM logo" width="64" height="64" />

### 🚀 [Launch EIM Schematic Lite Online](https://terback.github.io/EIM-Schematic-Lite/)

**https://terback.github.io/EIM-Schematic-Lite/** — runs entirely in your browser; nothing to install.

**Version 0.2.0** · [Changelog](CHANGELOG.md)

A lightweight, browser-based schematic drawing application for educators, engineers, students and
technical writers who need clean, professional electronic schematic diagrams — fast.

> Not an EDA tool. No simulation, netlists or PCB. Just drawing, with KiCad-style controls and
> one-click image export.

## Features

- Infinite SVG canvas with a configurable grid (dots/lines, spacing, opacity; display and snap are
  independent), mouse-centred zoom and middle-mouse panning
- ~35 built-in symbols (passives, semiconductors, ICs, switches, connectors, power, sources)
- KiCad-style hover shortcuts: **A** add · **W** wire · **R** rotate · **M** move · **G** drag ·
  **E** edit · **X/Y** mirror · **J** junction · **T** text · **L** label · **P** power
- Orthogonal wire drawing with anchor snapping; wires follow components when dragged (**G**)
- Automatic junction dots where three or more branches meet; crossings stay unconnected unless you
  press **J** on them
- IC/module generator with any number of pins, bulk pin entry, and editing of placed ICs (**E**)
- Per-LED colours
- Box / multi-selection, copy/paste, duplicate, undo/redo
- PNG (1×–4×, white or transparent) and standalone SVG export, auto-cropped to content
- `.schematic.json` project files, local autosave and recovery
- Custom SVG symbol import, IC/module symbol generator, reference image tracing, three themes

## Getting started

Requires Node.js 20+.

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # unit tests
npm run build    # static build in dist/ (for the GitHub Pages sub-path)
npm run preview  # serve that build at http://localhost:4173/EIM-Schematic-Lite/
```

## Deployment (GitHub Pages)

Every push to `main` runs [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml): `npm ci` →
type check → unit tests → build → deploy to
[terback.github.io/EIM-Schematic-Lite](https://terback.github.io/EIM-Schematic-Lite/). It deploys only
if all of these pass, and can also be started manually from the **Actions** tab ("Run workflow").

Production builds use the base path `/EIM-Schematic-Lite/` (set in `vite.config.ts`); `npm run dev`
still serves from `/`. To host at a domain root instead (e.g. Cloudflare Pages), build with
`npx tsc -b && npx vite build --base=/` and publish `dist`.

Note: saved work and the custom symbol library live in the browser's storage, which is per site.
Work saved on `localhost` or another domain does not appear on the GitHub Pages site; move it with
**Save** / **Open** (`.schematic.json` files).

## Keyboard shortcuts

| Key | Action | Key | Action |
|---|---|---|---|
| A | Add component | Del | Delete |
| W | Wire | Esc | Cancel |
| R | Rotate 90° CCW | Ctrl+D | Duplicate |
| M | Move (detach wires) | Ctrl+Z | Undo |
| G | Drag (keep wires) | Ctrl+Y / Ctrl+Shift+Z | Redo |
| E | Edit properties | Ctrl+S / Ctrl+O | Save / Open |
| X / Y | Mirror | Ctrl+A | Select all |
| J | Junction | Ctrl+C / Ctrl+V | Copy / Paste |
| T / L | Text / Label | Home | Fit to view |
| P | Power symbol | Wheel / Middle drag | Zoom / Pan |

Shortcuts act on the selection, or on the object under the mouse cursor if nothing is selected.

## Mouse

- **Click** selects; **Shift/Ctrl+click** adds to the selection; **drag** on an object moves it
  (wires follow). Drag a reference or value label to reposition it.
- **Drag on empty canvas**: left→right selects enclosed objects; right→left selects anything touched.
- **Double-click** a component or text to edit it. **Right-click** finishes or cancels the current tool.
- Drag a symbol from the library onto the canvas, or click it and then click on the canvas
  (repeat clicks to place several; `Esc` when done).

## Project files

Projects are saved as human-readable, versioned JSON (`*.schematic.json`). Custom symbols used in a
project are embedded in it, so it opens on another computer. Work is also autosaved in the browser
and restored on reload. Project files and browser data from earlier versions (before the EIM
rebrand) open unchanged; the internal file-format id remains `schematic-lite`.

See [DEVELOPMENT.md](DEVELOPMENT.md) for the roadmap, [CHANGELOG.md](CHANGELOG.md) for release notes and
[CLAUDE.md](CLAUDE.md) for architecture notes.
