# How to Add a New Official Symbol to Standard Library

The **Standard Library** is made of the built-in symbols (in code) and the **official symbols**
kept in this repository under `public/library/`. Official symbols are published with the site, are
read-only for users, and are loaded at startup from `public/library/manifest.json`.

This guide is for maintainers. No programming is needed; you need Node.js and a clone of the
repository.

Generated families are not edited by hand: the EIM products come from `scripts/eim-*.mts`, and
the Standard Library development boards and display modules (`symbols/development-boards/`,
`symbols/display-modules/`, and since v0.9.4 the MicroSD / ESP-01S modules in `symbols/sensors-modules/`)
from `scripts/std-boards.mts` with the pin map in `src/library/devboards/pinmaps.ts` and the
artwork in `symbols/other/` (or the product's `artDir`). Block Diagrams get a solid white body
from the generator (`IcSpec.fill`); a hand-written block symbol should give its body rectangle
`fill="#ffffff"` too. Change the pin map or the
artwork, run `node scripts/std-boards.mts`, then `npm run library:sync` (step 4).

## 1. Create the symbol in the app

1. Run the app (`npm run dev`) or use the live site.
2. Create the symbol with **Import SVG** (artwork) or **IC Builder** (pin-based blocks). In Import
   SVG choose the type: *Schematic symbol*, *Illustration (full colour)* or *Block / module*.
3. Place it once and check pins, labels and rotation. Fix it if needed.
4. In **My Library**, open the symbol's `⋯` menu → **Export symbol…**. You get
   `<Name>.symbol.json`.

Only publish artwork, product names and pinouts you are allowed to publish and that are correct.
Do not guess pinouts or product appearances.

## 2. Edit the metadata

Open the `.symbol.json` file in a text editor. The definition is under `"symbol"`:

| Field | Required | Notes |
|---|---|---|
| `id` | yes | **Stable, unique, never reused.** Use the `std-` prefix, lowercase, `a–z 0–9 - _ . :`, e.g. `std-eim-xyz-board`. Projects reference symbols by id. |
| `name` | yes | Display name. |
| `category` | yes | One of: Passive Components, Semiconductors, Integrated Circuits, Microcontrollers, Development Boards, Sensors & Modules, Switches & Connectors, Power, Displays, EIM Instruments, EIM Development Boards, EIM Circuit Modules, Other Components. Unknown categories are shown under Other Components. |
| `representation` | recommended | `schematic`, `illustration` or `block`. |
| `description`, `manufacturer`, `product`, `family`, `keywords`, `version` | optional | All searchable. `version` is free text such as `1.0`. |
| `refPrefix`, `defaultValue` | recommended | Reference prefix (e.g. `U`) and default value. |
| `body`, `pins`, `bounds`, `refPos`, `valuePos`, `texts`, `ic` | yes (as exported) | Leave as exported unless you know what you are changing. Pins must stay on the 10-unit grid. |

Do not add `"official"` — it is set by the app at runtime and ignored in files.

## 3. Put the file in the library folder

Save it under `public/library/symbols/<category-folder>/<file-name>.symbol.json`, for example
`public/library/symbols/sensors-modules/generic-xyz-module.symbol.json`.

**EIM products** go to the **EIM Library** instead: put them under `public/library/eim/`, e.g.
`public/library/eim/development-boards/eim-xyz-board.symbol.json`, with the category
`Instruments`, `Development Boards` or `Circuit Modules`. The folder decides the library; the same
manifest and the same commands are used. The instruments (MEGO, VEGO, Zoolark, MEGO Dual) are
generated from the original product SVGs with `node scripts/eim-instruments.mts`, and the
development boards (STEPico and STEPFPGA, Board View + Block Diagram) with
`node scripts/eim-boards.mts`, which reads the 40-pin maps in `src/library/eim/boards.ts` (the one
source for both representations). Rerun the generator (then `npm run library:sync`) if a source
SVG or a pin map changes; never edit the source SVGs or the generated files by hand. Source SVGs
are not listed in the manifest, so their file names are not restricted.

Paths may only use `A–Z a–z 0–9 _ - . /`. No spaces.

## 4. Update the manifest

```bash
npm run library:sync
```

This scans every `*.symbol.json` under `public/library/`, validates each one, and rewrites
`public/library/manifest.json` with relative paths in a stable order. It **does not write anything**
if any file has a problem, and prints the reasons. Problems it detects include:

- unsafe SVG (scripts, event handlers, `javascript:` URLs, external images, fonts or stylesheets)
- invalid JSON, missing fields, non-finite or out-of-range numbers, duplicate pin ids
- duplicate symbol ids across files
- invalid paths

Then check:

```bash
npm run library:validate   # read-only; fails if manifest.json is out of date
npm test
npm run dev                # the symbol appears under Standard Library → its category
```

## 5. Commit

Commit the new `.symbol.json` file **and** the updated `manifest.json` together on a branch, and open
a pull request. CI runs `npm run library:validate` before every deployment, so an invalid or
out-of-date library never reaches the live site.

## Changing or removing an official symbol

- **Change:** edit the file, keep the same `id`, bump `version`, run `npm run library:sync`.
  Existing projects keep the copy they embedded when the part was placed, so their drawings do not
  change; newly placed parts use the new definition.
- **Remove:** delete the file and run `npm run library:sync`. Projects that used it still open,
  because they embed the definition.
- **Never** reuse an old id for a different part.
