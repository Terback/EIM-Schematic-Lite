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

## Educational Illustration Library (V2.1.1)

The 40 icons in `src/editor/graphics/eduIcons.ts` (Hand Gestures, Operation & Motion, Assembly &
Tools, Physical Stimuli, Human & Biomedical) are stored in the source as SVG path markup; nothing
is downloaded at run time and no icon package is a dependency.

- **Original artwork (24 icons)**, drawn for EEDraw: all eight hand gestures, all eight Assembly &
  Tools icons (breadboard insertion / removal, Dupont connect / disconnect, screwdriver, wire
  cutter, alligator clip, test probe), Start, Pause, Slide, Flashlight, Sound Waves, Vibration,
  Speaking Person and Muscle / Arm.
- **Derived from Tabler Icons (16 icons)**, listed in `TABLER_DERIVED`: the outline path
  geometry of `power`, `rotate-clockwise`, `rotate`, `adjustments-horizontal`, `repeat`,
  `microphone`, `droplet`, `wind`, `flame`, `wave-sine`, `man`, `walk`, `run`, `ear`,
  `heart` and `brain`, sometimes with an added fill, accent or motion lines. Only these
  selected icons were copied (from the published outline SVGs, December 2026).

| | |
|---|---|
| Source | https://github.com/tabler/tabler-icons (https://tabler.io/icons) |
| Licence | MIT |

```
MIT License

Copyright (c) 2020-2026 Paweł Kuna

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Runtime libraries

React, Zustand, Tailwind CSS and MathJax (loaded lazily, equations only) are used under their own
licences, as declared in `package.json` / `package-lock.json`.
