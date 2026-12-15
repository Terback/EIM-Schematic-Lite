# Third-party assets

This file records every third-party asset used by EIM Schematic Lite and where it came from.

## Breadboard Library (v0.9.0)

**No third-party artwork is included.** All Breadboard Library graphics (breadboards, resistors,
capacitors, LED, diode, TO-92, generic DIP packages, tactile button, jumper-wire connectors) are
original, procedurally generated SVG written for this project:

- `src/library/breadboard/geometry.ts`: breadboard bodies, holes, rails and labels
- `src/library/breadboard/parts.ts`: physical parts
- `src/editor/renderer/jumperRender.ts`: jumper wires and their end connectors

### Fritzing parts (geometric reference only)

| | |
|---|---|
| Source | https://github.com/fritzing/fritzing-parts |
| Commit | `27535f2fd02097be9bed229b75aa8e9be282a4a0` (2026-07-23) |
| Files consulted | `core/Half_breadboard_v2.fzp` + its breadboard SVG, `core/breadboard2.fzp` (RSR 03MB102, 830 points) + its breadboard SVG |
| Licence (from the repository's `LICENSE.txt`) | "All graphics and documentation of Fritzing are licensed under Creative Commons Attribution-ShareALike 3.0 Unported." |
| Use | Only to check hole counts and hole spacing (pitch, row spacing, channel width, rail positions and grouping). |
| Copied into this repository | Nothing: no SVG, path data, images or `.fzp` files. |

The Fritzing artwork itself was **not** used. CC BY-SA 3.0 artwork would require derived graphics
to be published under the same licence. That would not suit EIM's own product illustrations,
which share the canvas and the exports. The repository was cloned outside this project for
reading only and is not a dependency, build input or runtime download.

Hole spacing on a breadboard (2.54 mm pitch, 7.62 mm between rows E and F, power rails in groups of
five) is a dimensional fact of the physical product and is not taken from Fritzing's artwork.

**Legal status:** this assessment was made during implementation (AI-assisted) and should be
reviewed by EIM. It is not legal advice, and no legal clearance has been obtained.

## EIM product artwork

The EIM instrument and development-board artwork (`public/library/eim/`) is EIM's own material.
It is unchanged by v0.9.0.

## Development boards and display modules (v0.9.3)

The artwork of the Arduino Uno R3, ESP32-S3-DevKitC-1, XIAO ESP32S3, SSD1306 and ST7789
symbols (`public/library/symbols/other/*.svg`) was supplied by the project owner as original
drawings. It is copied unchanged into the generated symbols (`scripts/std-boards.mts`); no
manufacturer artwork, photographs or logos are used. Product names identify the hardware only.

Pin maps (`src/library/devboards/pinmaps.ts`) follow the public documentation:

- Arduino UNO R3: A000066 datasheet, "Connector Pinouts" (JANALOG, JDIGITAL).
- ESP32-S3-DevKitC-1 v1.1: Espressif esp-dev-kits user guide, header block tables J1 and J3.
- XIAO ESP32S3: Seeed Studio wiki, pin list and pin multiplexing pages.
- SSD1306 / ST7789 modules: the pin names printed on the module.

Which header lies on which board edge follows the supplied artwork; the sources give the order
along each header.

## Sensors & Modules (v0.9.4)

`public/library/symbols/sensors-modules/SD Card Module.svg` and `ESP32 WiFi Module.svg` were
supplied by the project owner as original drawings and are committed unmodified; the generated
Board Views copy them unchanged (`scripts/std-boards.mts`). Despite its file name, the Wi-Fi
artwork shows an **ESP-01S (ESP8266)**: 14.3 × 24.5 mm outline with a PCB meander antenna, a QFN
chip with an SOIC-8 flash and a 2 × 4 header.

Pin maps (`src/library/devboards/pinmaps.ts`):

- ESP-01S: AZ-Delivery "ESP8266-01S" datasheet, page 6 (pin configuration drawing), checked
  against esp32.co.uk "ESP-01 / ESP-01S pinout" (pin 1 GND … pin 8 VCC, 3.3 V) and mischianti.org
  "ESP-01S high-resolution pinout". With the antenna at the top and the components facing the
  viewer: upper row GND, GPIO2, GPIO0, RXD; lower row TXD, EN, RST, VCC. The supplied artwork
  colours its pads differently (red top left); the datasheet order was used and the EIM dots are
  drawn over the pads.
- MicroSD Card Module: the pin names printed on the supplied artwork (VCC, CS, MOSI, CLK, MISO,
  GND), the same order as the common SPI microSD adapters (e.g. Core Electronics "MicroSD
  Adapter"). The exact model is not identified: 3.3 V-only and 5 V modules with a regulator use
  this header; the supply voltage is not stated in the symbol.

## Runtime libraries

React, Zustand, Tailwind CSS and MathJax (loaded lazily, equations only) are used under their own
licences, as declared in `package.json` / `package-lock.json`.
