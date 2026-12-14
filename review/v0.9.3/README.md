# v0.9.3 review assets

Visual acceptance examples for v0.9.3, built in the running app by
[`e2e/review-v093.mjs`](../../e2e/review-v093.mjs) (`npm run review-v093` in `e2e/` with the dev
server on port 4317). Each example has:

- `<name>.schematic.json`: the editable project (open it with **Open**),
- `<name>.png` / `<name>.svg`: the PNG (3×, white) and SVG exports of the whole drawing,
- `<name>-editor.png`: a screenshot of the editor after **Home** (fit to view).

| Example | Shows |
| --- | --- |
| **A** `A-flexible-breadboard-wiring` | STEPico Board View, Rotary Encoder and R2R DAC seated on a half-size breadboard (on their insertion footprints), curved and diagonal (angled) jumpers, Dupont connectors at 30° and 45°, jumpers above the artwork. |
| **B** `B-mixed-image-illustration` | A battery / resistor / LED schematic, an inserted SVG (`B-lamp-illustration.svg`, vector) and an inserted PNG (`B-waveform.png`, transparent background) cropped to its left half, an arrow and text. `B-mixed-image-illustration-region.png` / `.svg` are a Selected Region export. |
| **C** `C-xiao-and-displays` | XIAO ESP32S3, SSD1306 (I2C) and ST7789 (SPI) Board Views with pin names shown and curved jumpers, and their Block Diagrams with net labels. D4 / D5 = SDA / SCL, D8 / D10 = SCK / MOSI as in the Seeed pin list. |
| **D** `D-third-party-boards` | Arduino Uno R3 Board View (pin names shown) wired to a resistor and LED seated on a breadboard, the same circuit with the Uno Block Diagram, and the ESP32-S3-DevKitC-1 Board View attached to the breadboard plus its Block Diagram. |

`screenshots/` holds the editor screenshots of `e2e/v093.mjs` (sidebar menus, flexible jumpers,
module attachment, image crop, the new boards and displays).

The circuits are illustrations: nothing is simulated or checked electrically.
