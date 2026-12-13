# Pre-Breadboard stable checkpoint (v0.8.2)

A permanent recovery point of EIM Schematic Lite immediately before Breadboard development
(v0.9.0) started. It is a **recovery checkpoint, not a public release**: it is not merged into
`main`, not deployed, and has no `vX.Y.Z` release tag.

| | |
|---|---|
| Checkpoint date | 2026-12-13 |
| Stable version | 0.8.2 (`package.json`), CHANGELOG "Unreleased (in development)" |
| Verified baseline commit | `2ba994c635f9146bd3a5d72867a4cea9eae19709` |
| Stable branch | `stable/pre-breadboard-v0.8.2` (frozen: no further commits) |
| Checkpoint tag | `checkpoint-pre-breadboard-v0.8.2` (annotated) |
| Development branch it came from | `develop/v0.8.2` |
| Breadboard development branch | `develop/v0.9.0`, created from the checkpoint commit |

The checkpoint commit is the commit that adds this file, one commit after the verified baseline.
A commit cannot contain its own hash, so the baseline hash is recorded above; this commit changes
documentation only. The checkpoint commit hash is the one the tag and the stable branch point to:

```bash
git rev-parse checkpoint-pre-breadboard-v0.8.2^{commit}
```

## Included functionality

- Schematic editor (v0.7.0 feature set): KiCad-style keyboard editing, orthogonal wires with
  derived junctions, coloured wires, rotation / mirror / resize, clipboard, undo / redo, themes,
  grid, reference image, autosave and session recovery, `.schematic.json` save / open, PNG / SVG
  export.
- Standard Library (built-in symbols + official symbols, including the ANSI/IEEE zigzag resistor),
  EIM Library, My Library (IndexedDB; SVG import, IC generator, library import / export).
- Configurable EIM instruments: MEGO, MEGO Dual, VEGO, Zoolark (Function Generator / Oscilloscope),
  with display values and opacity.
- EIM development boards: STEPico and STEPFPGA, each as Board View and Block Diagram.
- Annotation shapes (rectangles, ellipses, lines, arrows, text boxes) and free text, with layers.
- Math equations (LaTeX via lazily loaded MathJax, stored as vector geometry).
- LTspice `.asc` import (v0.8.0) and import layout compaction (v0.8.1).
- No Connect markers and Selected Region PNG / SVG export (v0.8.2).
- Test launcher fix (`scripts/test.mjs`): `npm test` works from a lower-case Windows drive path.

## Verification results (baseline `2ba994c`)

All run on 2026-12-13 on Windows 11 with Node on PATH and Microsoft Edge for browser tests.

| Check | Result |
|---|---|
| `npm run library:validate` | Standard Library: 11 symbols valid; manifest up to date |
| `npm run typecheck` | 0 errors |
| `npm test` (no dev server running) | 17 files, 386 / 386 tests passed |
| `npm run build` | succeeded (only the usual chunk-size warning) |

Browser suites (`e2e/*.mjs`, Edge, playwright-core), on the dev server and on the production
preview (`vite preview`, base `/EIM-Schematic-Lite/`):

| Suite | Covers | Dev | Preview |
|---|---|---|---|
| `acceptance.mjs` | general editing, save / open, autosave, PNG / SVG export | 61 / 61 | 61 / 61 |
| `annotations.mjs` | shapes, arrows, text, layers, export | 46 / 46 | 46 / 46 |
| `instruments.mjs` | MEGO / VEGO / Zoolark settings, opacity, save / reload | 84 / 84 | 84 / 84 |
| `equations.mjs` | Math equations, export | 39 / 39 | 39 / 39 |
| `boards.mjs` | STEPico / STEPFPGA / MEGO Dual, autosave, save / reopen | 54 / 54 (see note) | 54 / 54 |
| `ltspice.mjs` | LTspice import and layout compaction | 54 / 54 | 54 / 54 |
| `v082.mjs` | No Connect markers, Selected Region PNG / SVG export | 48 / 48 | 48 / 48 |

Note: in one dev-server pass `boards.mjs` stopped with a Playwright `TimeoutError` after saving
the project file, before reopening it finished. Two immediate reruns passed 54 / 54, as did the
preview run and the previous full pass. The cause was not established; it did not reproduce.

Unit test startup: the earlier intermittent "Cannot read properties of undefined (reading
'config')" failure was traced to Vitest being started from a lower-case drive path (`c:\...`):
reproduced 3 / 3 from `c:\`, never from `C:\`. It is fixed in this baseline by `scripts/test.mjs`
(`npm test`); a bare `npx vitest` from a lower-case drive path still shows it.

## Known limitations

The full list is in `DEVELOPMENT.md` ("Known limitations / next steps"). The main ones:

- LTspice import maps only the listed symbols; others become reported placeholders.
- `G` keeps routing orthogonal by sliding a corner or adding an elbow; it does not re-route.
- Reference image edits are not part of undo history.
- Instrument values are illustrative (typed in, never calculated).
- No Connect markers have a fixed size and colour.
- Region export clips with an SVG clip path (partly visible objects keep their full geometry in
  the file); the region is kept for the session only.

## Local launch

```bash
git fetch origin --tags
git switch stable/pre-breadboard-v0.8.2   # read-only use; do not commit here
npm ci
npm run dev          # http://localhost:5173/
npm test
npm run build && npm run preview   # production build at /EIM-Schematic-Lite/
```

## Recovery

To continue work from the checkpoint without touching any existing branch:

```bash
git fetch origin --tags
git switch -c develop/recovery-from-v0.8.2 checkpoint-pre-breadboard-v0.8.2
npm ci
npm run dev
```

No reset, force push or branch deletion is needed. The stable branch
`stable/pre-breadboard-v0.8.2` and the tag `checkpoint-pre-breadboard-v0.8.2` point to the same
commit and must never be moved, modified or deleted.
