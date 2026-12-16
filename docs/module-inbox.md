# Module Inbox: importing module artwork

Internal workflow for adding sensor / display / development-board modules to the Standard
Library from supplied SVG artwork. The summary and the rules are in `CLAUDE.md`
("Module Inbox workflow"); this file holds the step-by-step template.

Quality references: `mpu6050-module`, `ad9833-module`, `microsd-module`, `esp-01s` in
`src/library/devboards/pinmaps.ts`.

## 1. Scan

```
node scripts/module-inbox.mts scan          # read-only; --json for the full report
```

For each SVG the report gives:

- **Duplicates.** A file is a duplicate if it has the same drawing as library artwork or as an
  earlier inbox file. Comments, whitespace and line endings are ignored. Duplicates are never
  imported again.
- **Problems.** It flags scripts, external references, `foreignObject`, embedded rasters, and a
  viewBox that is not `0 0 w h` (scripts/std-boards.mts needs that form).
- **Printed labels.** Each `<text>` is listed with its position. `↻` marks rotated text: its
  position is relative to its own group.
- **Contact candidates.** These are circle centres, `translate(x, y)` group origins and the
  centres of small rects. Runs at the 2.54 mm pitch (25.4 artwork units) are listed as rows.

The scan only shows what is drawn. It never decides a pinout.

## 2. Identify and research

- Identify the module from its artwork: the printed name, chips, connectors and size.
- Find the pinout in a reliable source, such as the manufacturer's datasheet or the module
  maker's documentation.
- The pin names printed on the artwork are the primary ground truth. Use the source to confirm
  them and to name each signal.
- If the artwork and the sources disagree, stop and report it. The same applies if a contact
  position cannot be read from the artwork, or the module cannot be identified. Leave the file
  in the inbox.

## 3. Promote the artwork (bytes unchanged)

```
node scripts/module-inbox.mts promote "<inbox file>.svg" "<Library Name>.svg" [sensors-modules|other|...]
```

Promote never overwrites an existing file. Replacing existing artwork needs the user's approval.
Never edit the promoted SVG afterwards.

## 4. Pin map entry

Add a `DevProduct` to `src/library/devboards/pinmaps.ts` and list it in `DEV_PRODUCTS`. Add its
source to the header comment. Template:

```ts
// ── <Module name> ── <what was identified from the artwork>; contacts read from <shape> in
// the artwork, names as printed: <A, B, C …> (<source>).
const xyz = Array.from({ length: N }, (_, i) => ({ x: Math.round((X0 + PITCH * i) * 10) / 10, y: Y }));
export const XYZ_MODULE: DevProduct = {
  key: 'xyz-module',                      // stable: becomes xyz-module-board / xyz-module-block
  product: 'XYZ <function> Module (<bus>)',
  manufacturer: 'Generic',                // or the real maker / form factor
  category: 'Sensors & Modules',          // or 'Display Modules' / 'Development Boards'
  art: '<Library Name>.svg',
  artDir: 'sensors-modules',
  pitch: PITCH,
  seat: true,                             // ONLY for one straight male header row at 2.54 mm
  contacts: [
    // id (stable, lower case), printed name, header number, group, contact centre, label edge, tooltip
    c('vcc', 'VCC', '1', 'power', xyz[0], 'bottom', 'supply, <range>'),
    c('gnd', 'GND', '2', 'gnd', xyz[1], 'bottom'),
    c('sda', 'SDA', '3', 'signal', xyz[2], 'bottom', 'I2C data'),
  ],
  block: { left: ['vcc', 'gnd'], right: ['sda'], centre: 'XYZ' },
  description: { board: '…module illustration… connection points …', block: '… same anchors as the module illustration.' },
  keywords: ['XYZ', '<chip>', '<bus>', 'module'],
};
```

Rules for the entry:

- **Contact positions (v0.9.12 rule).** `at` is the PHYSICAL connection point, never the PCB
  edge or the base of a header:
  - protruding header pin (straight or right-angle): the outer tip of the metal pin, i.e. the end
    of its leg path / rect farther from the board;
  - through-hole pad, solder pad, castellated pad: the pad centre;
  - socket or connector (SMA, jack): the centre contact.
  Read the coordinate from the drawn shape (path end point, rect edge midpoint, circle centre,
  translate). `devBoards.test.ts` fails if a contact is not a drawn pad centre or pin tip, or if it
  lies on a pin (or the header body within half a pitch of its base) without being its tip.
  Breadboard seating uses the same anchors, so seated modules put their pin tips in the holes.
- **First contact.** List a header contact first. It becomes the grid origin, so the header
  lands on the 10-unit grid.
- **Groups.** Use `power` (red), `gnd` (black), `signal` (green), `analog` (yellow) or `nc`
  (hollow).
- **Label edges.** Use `top` or `bottom` for rows, and `right` for a header column on the right
  edge (names are then drawn horizontally).
- **Every contact.** Include every header, connector and output terminal, for example SMA or
  screw terminals. Never include mounting holes or decorative parts.

## 5. Generate, test, QA

```
node scripts/std-boards.mts && npm run library:sync
npm run library:validate && npm run typecheck && npm test && npm run build
npx vite preview --port 4317 --strictPort        # then, from the e2e set-up:
node e2e/module-qa.mjs http://localhost:4317/EIM-Schematic-Lite/ <out> <key> [<key> …]
```

`module-qa.mjs` checks each module's library entries and that both views share pin ids and names.
It also checks:

- Terminal dots sit on the anchors.
- The anchors match the rendered artwork geometry: every anchor lies on drawn artwork, and on a
  protruding pin it is the outer tip (no metal beyond a contact).
- Modules with an insertion footprint seat on a breadboard with every footprint pin on a hole,
  also after a mouse drag by two columns (`<key>-seated.png`).
- Every anchor snaps a wire at rotations 0, 90, 180 with mirror, and 270 at ×1.5 scale.
- A UI-drawn wire ends on every pin.
- The module appears in the BOM.
- Save and reopen work, and SVG and PNG export work.

Run it with the new keys plus `mpu6050-module` as a reference. Inspect `<key>-board.png`,
`<key>-block.png`, `<key>-seated.png` and `all-modules.png` for artwork quality, proportions and
that every dot sits on a pin tip or pad.

Only `std-boards.mts` output for the new keys should differ. Existing symbol files must be
byte-identical apart from line endings: check with `git diff --ignore-cr-at-eol --stat`.

## 6. Release, then clean

Follow the release steps in `CLAUDE.md`: version bump, CHANGELOG, merge, tag, `stable/` branch,
push `main` then the tag. Then verify both sites. Only after both deployments have succeeded:

```
node scripts/module-inbox.mts clean "<inbox file>.svg" …
```

Clean deletes an inbox file only if its exact drawing is on `origin/main`. Anything else is kept
and reported.
