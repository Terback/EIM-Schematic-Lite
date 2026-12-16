// Development boards and display modules of the Standard Library (v0.9.3): the ONE source of
// their pin maps. The generator (scripts/std-boards.mts) builds both representations of each
// product from it (Board View: the supplied artwork; Block Diagram: the IC generator), and the
// unit tests check the published symbol files and the artwork against it.
//
// `at` is the contact centre in the supplied artwork (public/library/symbols/other/, never
// modified), read from its <circle cx cy> or <g transform="translate(x, y)">. Anchor ids are the
// same in both representations, so swapping one for the other keeps wires.
//
// Sources:
//   Arduino UNO R3: A000066 datasheet, section 5 "Connector Pinouts" (JANALOG 1–14, JDIGITAL 1–18).
//   ESP32-S3-DevKitC-1 v1.1: Espressif esp-dev-kits user guide, header block tables J1 and J3.
//   XIAO ESP32S3: Seeed Studio wiki, pin list (D0 = GPIO1 … D10 = GPIO9; not the ESP32-C6 map).
//   SSD1306 / ST7789 modules: the pin names printed on the module (as drawn in the artwork).
//   microSD module (v0.9.4): the six names printed on the supplied artwork; the same order and
//     3.3 V supply as Core Electronics' "microSD Adapter" (3.3V, CS, MOSI, CLK, MISO, GND).
//   ESP-01S (v0.9.4): AZ-Delivery "ESP8266-01S Modul Datenblatt", section 3 "Pin Configuration"
//     (component-side drawing); pin numbers 1–8 as esp32.co.uk "ESP-01 / ESP-01S Pinout".
//   MPU6050 module (v0.9.10): the eight names printed on the supplied artwork, left → right
//     VCC, GND, SCL, SDA, XDA, XCL, AD0, INT: the GY-521 breakout order (InvenSense MPU-6000/6050
//     datasheet for the signals: I2C SCL / SDA, auxiliary I2C XDA / XCL, AD0 = address bit, INT).
//   AD9833 module (v0.9.10): the five names printed next to the right-angle header, top → bottom
//     SFY (FSYNC), CLK (SCLK), DAT (SDATA), GND, VCC, as on the common "AD9833 DDS" SMA module;
//     MCLK and VOUT are the two SMA connectors (labels printed under them). Signals per the
//     Analog Devices AD9833 datasheet (FSYNC / SCLK / SDATA serial interface, MCLK, VOUT).
//   HC-SR04 (v0.9.11): the four names printed on the supplied artwork, left → right VCC, TRIG,
//     ECHO, GND (the standard HC-SR04 order; 5 V supply).
//   AD8232 ECG module (v0.9.11): EIM Academy "Electrocardiogram" lab, figure 2.3.5: the header
//     names printed on the module, left → right GND, 3.3V, OUTPUT, LO-, LO+, SDN (the module is
//     drawn as in the supplied artwork: jack at the top, three pads on the left edge, header at the
//     bottom). The three electrode pads on the left edge are not named there: no contacts.
//   AD8221 EMG module (v0.9.11): EIM Academy "Electromyography" lab, its pin table and figure
//     3.3.7: the three left pins are the supply, +VS (+9 V), GND, -VS (-9 V), the two right pins
//     the output, SIG (amplified EMG signal), GND, left → right, jack at the top as in the artwork.
//     The electrode jack is not a header contact.
//   MAX30102 module (v0.9.12): the pinout supplied with the redrawn artwork (component side,
//     sensor window up): lower row, left → right, 1 GND, 2 SCL, 3 SDA, 4 VIN; upper row, left →
//     right, 5 INT, 6 IRD, 7 RD, 8 GND. IRD / RD = the IR and red LED driver pins (MAX30102
//     datasheet IR_DRV / R_DRV); supply 3.3 V or 5 V as in the EIM Academy Blood Oximeter lab.
// Contacts are the PHYSICAL connection points (v0.9.12): the outer tip of a protruding header pin;
// the centre of a through-hole pad, edge pad or socket contact otherwise. The unit tests check this
// against the artwork geometry.
// Which header lies on which edge follows the supplied artwork (its colour coding matches the
// tables contact for contact); the sources above state the order along each header, not the side.

export type ContactGroup = 'power' | 'negative' | 'gnd' | 'signal' | 'analog' | 'nc';

export interface Contact {
  id: string;
  name: string;
  /** Header position as the source numbers it (empty when the source gives none). */
  number: string;
  group: ContactGroup;
  /** Alternate functions / notes (tooltip). */
  alt?: string;
  /** Contact centre in artwork units. */
  at: { x: number; y: number };
  /** Edge of the Board View the label goes to ('right': a header column on the right edge). */
  edge: 'top' | 'bottom' | 'right';
}

export interface DevProduct {
  key: string;
  product: string;
  manufacturer: string;
  category: 'Development Boards' | 'Display Modules' | 'Sensors & Modules';
  /** Artwork file in public/library/symbols/<artDir>/ (default 'other'). */
  art: string;
  artDir?: string;
  /**
   * Insertion footprint (v0.9.4): every contact, when they form ONE straight header row at the
   * 2.54 mm pitch (a single-row male header fits a breadboard row, one contact per strip).
   * v0.9.11: a gap of whole pitches inside the row is allowed (AD8221: 3 + 2 pins).
   * Never set for two-row headers: their rows would short in a breadboard strip.
   */
  seat?: boolean;
  /** Artwork header pitch (artwork units per 2.54 mm). */
  pitch: number;
  contacts: Contact[];
  /** Block Diagram: contact ids down the left and right sides. */
  block: { left: string[]; right: string[]; centre?: string };
  description: { board: string; block: string };
  keywords: string[];
}

/** EIM terminal colours (same as the EIM products). NC: hollow. */
export const CONTACT_COLORS: Record<ContactGroup, string> = {
  power: '#dc2626',
  negative: '#2563eb',
  gnd: '#111111',
  signal: '#16a34a',
  analog: '#f2c94c',
  nc: '#ffffff',
};

const PITCH = 25.4;
const row = (x0: number, y: number, n: number, gapAfter?: number, gap = 0) =>
  Array.from({ length: n }, (_, i) => ({ x: Math.round((x0 + PITCH * i + (gapAfter !== undefined && i > gapAfter ? gap : 0)) * 10) / 10, y }));

const c = (id: string, name: string, number: string, group: ContactGroup, at: { x: number; y: number }, edge: Contact['edge'], alt?: string): Contact => ({
  id,
  name,
  number,
  group,
  ...(alt ? { alt } : {}),
  at,
  edge,
});

// ── Arduino UNO R3 ── (USB-B and barrel jack on the left, as drawn)
// Top edge, left → right: JDIGITAL 18 … 1 in two headers (10 + 8; the drawn gap between D8 and D7
// is 43.4 units). Bottom edge, left → right: JANALOG 1 … 8 (power), then 9 … 14 (A0–A5).
const unoTop = row(199.3, 27, 18, 9, 43.4 - PITCH);
const unoBottom = row(295.3, 515, 14, 7, 48.2 - PITCH);
const UNO_DIGITAL: [string, string, ContactGroup, string?][] = [
  // JDIGITAL 1 … 18
  ['d0', 'D0', 'signal', 'RX'],
  ['d1', 'D1', 'signal', 'TX'],
  ['d2', 'D2', 'signal'],
  ['d3', 'D3', 'signal'],
  ['d4', 'D4', 'signal'],
  ['d5', 'D5', 'signal'],
  ['d6', 'D6', 'signal'],
  ['d7', 'D7', 'signal'],
  ['d8', 'D8', 'signal'],
  ['d9', 'D9', 'signal'],
  ['d10', 'D10', 'signal', 'SPI chip select (SS)'],
  ['d11', 'D11', 'signal', 'SPI MOSI'],
  ['d12', 'D12', 'signal', 'SPI MISO'],
  ['d13', 'D13', 'signal', 'SPI clock (SCK)'],
  ['gnd-3', 'GND', 'gnd'],
  ['aref', 'AREF', 'analog', 'analog reference voltage'],
  ['sda', 'SDA', 'signal', 'I2C data, the same signal as A4'],
  ['scl', 'SCL', 'signal', 'I2C clock, the same signal as A5'],
];
const UNO_ANALOG: [string, string, ContactGroup, string?][] = [
  // JANALOG 1 … 14
  ['nc', 'NC', 'nc', 'not connected'],
  ['ioref', 'IOREF', 'power', 'logic voltage reference, connected to 5V'],
  ['reset', 'RESET', 'signal'],
  ['3v3', '3V3', 'power'],
  ['5v', '5V', 'power'],
  ['gnd-1', 'GND', 'gnd'],
  ['gnd-2', 'GND', 'gnd'],
  ['vin', 'VIN', 'power', 'voltage input'],
  ['a0', 'A0', 'analog', 'analog input / GPIO'],
  ['a1', 'A1', 'analog', 'analog input / GPIO'],
  ['a2', 'A2', 'analog', 'analog input / GPIO'],
  ['a3', 'A3', 'analog', 'analog input / GPIO'],
  ['a4', 'A4', 'analog', 'analog input / I2C SDA'],
  ['a5', 'A5', 'analog', 'analog input / I2C SCL'],
];

export const ARDUINO_UNO: DevProduct = {
  key: 'arduino-uno',
  product: 'Arduino Uno R3',
  manufacturer: 'Arduino',
  category: 'Development Boards',
  art: 'Arduino Uno.svg',
  pitch: PITCH,
  contacts: [
    ...UNO_DIGITAL.map(([id, name, g, alt], i) => c(id, name, `JD${i + 1}`, g, unoTop[17 - i], 'top', alt)),
    ...UNO_ANALOG.map(([id, name, g, alt], i) => c(id, name, `JA${i + 1}`, g, unoBottom[i], 'bottom', alt)),
  ],
  block: {
    left: ['vin', '5v', '3v3', 'ioref', 'reset', 'aref', 'nc', 'gnd-1', 'gnd-2', 'gnd-3', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'sda', 'scl'],
    right: ['d0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8', 'd9', 'd10', 'd11', 'd12', 'd13'],
    centre: 'ATmega328P',
  },
  description: {
    board:
      'Arduino UNO R3 (board illustration, USB on the left) with every header contact as a connection point: D0–D13, A0–A5, SDA, SCL, AREF, IOREF, RESET, 3V3, 5V, VIN, NC and three separate GND contacts. Pin numbers are the datasheet positions (JDIGITAL 1–18, JANALOG 1–14).',
    block: 'Arduino UNO R3 as a block diagram (ATmega328P): the same contacts, names and anchors as the Board View.',
  },
  keywords: ['Arduino', 'Uno', 'UNO R3', 'ATmega328P', 'development board', 'microcontroller', 'pinout'],
};

// ── ESP32-S3-DevKitC-1 v1.1 ── (antenna on the left, the two USB-C ports on the right, as drawn)
// Top edge, left → right: J1 1 … 22. Bottom edge, left → right: J3 1 … 22.
const J1: [string, ContactGroup, string?][] = [
  ['3V3', 'power'], ['3V3', 'power'], ['RST', 'signal', 'EN'],
  ['GPIO4', 'signal', 'TOUCH4, ADC1_CH3'], ['GPIO5', 'signal', 'TOUCH5, ADC1_CH4'], ['GPIO6', 'signal', 'TOUCH6, ADC1_CH5'],
  ['GPIO7', 'signal', 'TOUCH7, ADC1_CH6'], ['GPIO15', 'signal', 'U0RTS, ADC2_CH4, XTAL_32K_P'], ['GPIO16', 'signal', 'U0CTS, ADC2_CH5, XTAL_32K_N'],
  ['GPIO17', 'signal', 'U1TXD, ADC2_CH6'], ['GPIO18', 'signal', 'U1RXD, ADC2_CH7, CLK_OUT3'], ['GPIO8', 'signal', 'TOUCH8, ADC1_CH7, SUBSPICS1'],
  ['GPIO3', 'signal', 'TOUCH3, ADC1_CH2'], ['GPIO46', 'signal'], ['GPIO9', 'signal', 'TOUCH9, ADC1_CH8, FSPIHD'],
  ['GPIO10', 'signal', 'TOUCH10, ADC1_CH9, FSPICS0'], ['GPIO11', 'signal', 'TOUCH11, ADC2_CH0, FSPID'], ['GPIO12', 'signal', 'TOUCH12, ADC2_CH1, FSPICLK'],
  ['GPIO13', 'signal', 'TOUCH13, ADC2_CH2, FSPIQ'], ['GPIO14', 'signal', 'TOUCH14, ADC2_CH3, FSPIWP'], ['5V', 'power'], ['GND', 'gnd'],
];
const OCTAL = 'used by modules with octal SPI flash / PSRAM (e.g. N16R8): not for external use there';
const J3: [string, ContactGroup, string?][] = [
  ['GND', 'gnd'], ['TX', 'signal', 'GPIO43, U0TXD'], ['RX', 'signal', 'GPIO44, U0RXD'],
  ['GPIO1', 'signal', 'TOUCH1, ADC1_CH0'], ['GPIO2', 'signal', 'TOUCH2, ADC1_CH1'], ['GPIO42', 'signal', 'MTMS'],
  ['GPIO41', 'signal', 'MTDI'], ['GPIO40', 'signal', 'MTDO'], ['GPIO39', 'signal', 'MTCK'],
  ['GPIO38', 'signal', 'RGB LED (board v1.1)'], ['GPIO37', 'signal', OCTAL], ['GPIO36', 'signal', OCTAL],
  ['GPIO35', 'signal', OCTAL], ['GPIO0', 'signal'], ['GPIO45', 'signal'],
  ['GPIO48', 'signal'], ['GPIO47', 'signal'], ['GPIO21', 'signal'],
  ['GPIO20', 'signal', 'USB D+'], ['GPIO19', 'signal', 'USB D−'], ['GND', 'gnd'], ['GND', 'gnd'],
];
const espTop = row(38, 18, 22);
const espBottom = row(38, 243, 22);

export const ESP32_S3_DEVKIT: DevProduct = {
  key: 'esp32-s3-devkitc-1',
  product: 'ESP32-S3-DevKitC-1',
  manufacturer: 'Espressif',
  category: 'Development Boards',
  art: 'ESP32S3.svg',
  pitch: PITCH,
  contacts: [
    ...J1.map(([name, g, alt], i) => c(`j1-${i + 1}`, name, `J1-${i + 1}`, g, espTop[i], 'top', alt)),
    ...J3.map(([name, g, alt], i) => c(`j3-${i + 1}`, name, `J3-${i + 1}`, g, espBottom[i], 'bottom', alt)),
  ],
  block: {
    left: J1.map((_, i) => `j1-${i + 1}`),
    right: J3.map((_, i) => `j3-${i + 1}`),
    centre: 'ESP32-S3-WROOM-1',
  },
  description: {
    board:
      'Espressif ESP32-S3-DevKitC-1 v1.1 with an ESP32-S3-WROOM-1 module and two USB-C ports (board illustration, antenna on the left): all 44 header contacts as connection points, J1 1–22 along the top and J3 1–22 along the bottom, as in the Espressif header tables.',
    block: 'Espressif ESP32-S3-DevKitC-1 v1.1 as a block diagram: J1 on the left, J3 on the right, the same contacts and anchors as the Board View.',
  },
  keywords: ['ESP32', 'ESP32-S3', 'DevKitC', 'DevKitC-1', 'WROOM', 'Espressif', 'dual USB', 'development board', 'microcontroller', 'Wi-Fi', 'pinout'],
};

// ── Seeed Studio XIAO ESP32S3 ── (USB-C on the left, as drawn)
// Top edge, left → right: D0 … D6. Bottom edge, left → right: 5V, GND, 3V3, D10, D9, D8, D7.
const xTop = row(43, 17.5, 7);
const xBottom = row(43, 163.5, 7);
const XIAO_D: [string, string][] = [
  ['GPIO1', 'A0, TOUCH1'],
  ['GPIO2', 'A1, TOUCH2'],
  ['GPIO3', 'A2, TOUCH3'],
  ['GPIO4', 'A3, TOUCH4'],
  ['GPIO5', 'A4, I2C SDA, TOUCH5'],
  ['GPIO6', 'A5, I2C SCL, TOUCH6'],
  ['GPIO43', 'UART TX'],
  ['GPIO44', 'UART RX'],
  ['GPIO7', 'A8, SPI SCK, TOUCH7'],
  ['GPIO8', 'A9, SPI MISO, TOUCH8'],
  ['GPIO9', 'A10, SPI MOSI, TOUCH9'],
];
const xd = (n: number, at: { x: number; y: number }, edge: 'top' | 'bottom') => c(`d${n}`, `D${n}`, '', 'signal', at, edge, `${XIAO_D[n][0]}, ${XIAO_D[n][1]}`);

export const XIAO_ESP32S3: DevProduct = {
  key: 'xiao-esp32s3',
  product: 'XIAO ESP32S3',
  manufacturer: 'Seeed Studio',
  category: 'Development Boards',
  art: 'ESP32S3 Xiao.svg',
  pitch: PITCH,
  contacts: [
    ...[0, 1, 2, 3, 4, 5, 6].map((n, i) => xd(n, xTop[i], 'top')),
    c('5v', '5V', '', 'power', xBottom[0], 'bottom', 'VBUS, power input / output'),
    c('gnd', 'GND', '', 'gnd', xBottom[1], 'bottom'),
    c('3v3', '3V3', '', 'power', xBottom[2], 'bottom', '3.3 V output'),
    ...[10, 9, 8, 7].map((n, i) => xd(n, xBottom[3 + i], 'bottom')),
  ],
  block: {
    left: ['5v', '3v3', 'gnd', 'd0', 'd1', 'd2', 'd3'],
    right: ['d4', 'd5', 'd6', 'd7', 'd8', 'd9', 'd10'],
    centre: 'ESP32-S3',
  },
  description: {
    board:
      'Seeed Studio XIAO ESP32S3 (board illustration, USB-C on the left) with its 14 edge contacts as connection points: D0–D10, 5V, GND and 3V3. D0 = GPIO1 … D5 = GPIO6, D6 = GPIO43 (TX), D7 = GPIO44 (RX), D8–D10 = GPIO7–GPIO9.',
    block: 'Seeed Studio XIAO ESP32S3 as a block diagram: the same 14 contacts, names and anchors as the Board View.',
  },
  keywords: ['XIAO', 'XIAO ESP32S3', 'ESP32-S3', 'Seeed', 'Seeed Studio', 'development board', 'microcontroller', 'Wi-Fi', 'pinout'],
};

// ── SSD1306 OLED module (I2C, 4 pins) ── header along the top, left → right as printed: GND, VCC, SCL, SDA.
const oled = [96.9, 122.3, 147.7, 173.1].map((x) => ({ x, y: 22 }));
export const SSD1306_OLED: DevProduct = {
  key: 'ssd1306-oled',
  product: 'SSD1306 OLED',
  manufacturer: 'Generic',
  category: 'Display Modules',
  art: 'ssd1306.svg',
  pitch: PITCH,
  contacts: [
    c('gnd', 'GND', '', 'gnd', oled[0], 'top'),
    c('vcc', 'VCC', '', 'power', oled[1], 'top'),
    c('scl', 'SCL', '', 'signal', oled[2], 'top', 'I2C clock'),
    c('sda', 'SDA', '', 'signal', oled[3], 'top', 'I2C data'),
  ],
  block: { left: ['vcc', 'gnd'], right: ['scl', 'sda'], centre: 'SSD1306' },
  description: {
    board: 'SSD1306 OLED display module with a four-pin I2C header (module illustration): GND, VCC, SCL and SDA, as printed on the module.',
    block: 'SSD1306 OLED display module as a block diagram: GND, VCC, SCL and SDA, the same anchors as the module illustration.',
  },
  keywords: ['SSD1306', 'OLED', 'display', 'I2C', 'screen', 'display module', 'module'],
};

// ── ST7789 LCD module (SPI, 8 pins) ── header along the top, left → right as printed:
// GND, VCC, SCL, SDA, RES, DC, CS, BLK. The interface is SPI (no I2C); SCL / SDA are the
// module's own pin names, kept as printed.
const lcd = Array.from({ length: 8 }, (_, i) => ({ x: Math.round((71.1 + PITCH * i) * 10) / 10, y: 24 }));
export const ST7789_LCD: DevProduct = {
  key: 'st7789-lcd',
  product: 'ST7789 LCD',
  manufacturer: 'Generic',
  category: 'Display Modules',
  art: 'st7789.svg',
  pitch: PITCH,
  contacts: [
    c('gnd', 'GND', '', 'gnd', lcd[0], 'top'),
    c('vcc', 'VCC', '', 'power', lcd[1], 'top'),
    c('scl', 'SCL', '', 'signal', lcd[2], 'top', 'serial clock (SPI interface)'),
    c('sda', 'SDA', '', 'signal', lcd[3], 'top', 'serial data (SPI interface)'),
    c('res', 'RES', '', 'signal', lcd[4], 'top', 'reset'),
    c('dc', 'DC', '', 'signal', lcd[5], 'top', 'data / command'),
    c('cs', 'CS', '', 'signal', lcd[6], 'top', 'chip select'),
    c('blk', 'BLK', '', 'signal', lcd[7], 'top', 'backlight control'),
  ],
  block: { left: ['vcc', 'gnd', 'blk'], right: ['scl', 'sda', 'res', 'dc', 'cs'], centre: 'ST7789' },
  description: {
    board:
      'ST7789 colour LCD display module with an eight-pin SPI header (module illustration): GND, VCC, SCL, SDA, RES, DC, CS and BLK, as printed on the module. Not an I2C device.',
    block: 'ST7789 colour LCD display module as a block diagram: the same eight contacts and anchors as the module illustration.',
  },
  keywords: ['ST7789', 'LCD', 'TFT', 'display', 'SPI', 'screen', 'display module', 'module'],
};

// ── microSD card module (SPI, 6 pins) ── one header along the bottom edge, left → right as
// printed on the supplied artwork: VCC, CS, MOSI, CLK, MISO, GND (y 236, pitch 25.4). Pin names as
// printed; no chip-level pin data. Supply: 3.3 V on this adapter type (variants with a regulator
// and level shifter take 5 V: check the board).
const sd = Array.from({ length: 6 }, (_, i) => ({ x: Math.round((29 + PITCH * i) * 10) / 10, y: 236 }));
export const MICROSD_MODULE: DevProduct = {
  key: 'microsd-module',
  product: 'MicroSD Card Module (SPI)',
  manufacturer: 'Generic',
  category: 'Sensors & Modules',
  art: 'SD Card Module.svg',
  artDir: 'sensors-modules',
  pitch: PITCH,
  seat: true,
  contacts: [
    c('vcc', 'VCC', '1', 'power', sd[0], 'bottom', 'supply, 3.3 V on this adapter type (5 V only on variants with a regulator)'),
    c('cs', 'CS', '2', 'signal', sd[1], 'bottom', 'SPI chip select (active low)'),
    c('mosi', 'MOSI', '3', 'signal', sd[2], 'bottom', 'SPI data in to the card (DI)'),
    c('clk', 'CLK', '4', 'signal', sd[3], 'bottom', 'SPI clock (SCK)'),
    c('miso', 'MISO', '5', 'signal', sd[4], 'bottom', 'SPI data out from the card (DO)'),
    c('gnd', 'GND', '6', 'gnd', sd[5], 'bottom'),
  ],
  block: { left: ['vcc', 'gnd'], right: ['cs', 'mosi', 'clk', 'miso'], centre: 'microSD' },
  description: {
    board:
      'MicroSD card module with a six-pin SPI header (module illustration): VCC, CS, MOSI, CLK, MISO and GND, as printed on the module, 2.54 mm pitch. Its single header row can be inserted into a breadboard. Supply 3.3 V on this adapter type; check your board.',
    block: 'MicroSD card module as a block diagram: VCC, GND and the SPI signals CS, MOSI, CLK and MISO, the same anchors as the module illustration.',
  },
  keywords: ['SD', 'microSD', 'micro SD', 'TF', 'SD card', 'card reader', 'SPI', 'storage', 'memory', 'module'],
};

// ── ESP-01S Wi-Fi module (ESP8266) ── identified from the artwork: 14.3 × 24.5 mm (10 artwork
// units per mm), meander PCB antenna, QFN SoC on the left, SOIC-8 flash on the right, 2 × 4 header
// at 2.54 mm: the Ai-Thinker ESP-01 / ESP-01S form factor (ESP8266EX), not an ESP32. The datasheet
// drawing (component side) turned so the antenna is at the top, as in the artwork (its chip and
// flash then sit where the artwork has them):
//   upper row (chip side), left → right: GND (1, square pad), GPIO2 (2), GPIO0 (3), RXD (4)
//   lower row (board edge), left → right: TXD (5), EN / CH_PD (6), RST (7), VCC (8)
// The pad colours in the supplied artwork (red at the upper left, black at the lower right) do not
// match this pinout; the EIM terminal dots drawn on each contact follow the datasheet.
const e01Top = [35.9, 61.3, 86.7, 112.1].map((x) => ({ x, y: 196.6 }));
const e01Bottom = [35.9, 61.3, 86.7, 112.1].map((x) => ({ x, y: 222 }));
export const ESP01S_MODULE: DevProduct = {
  key: 'esp-01s',
  product: 'ESP-01S Wi-Fi Module (ESP8266)',
  manufacturer: 'Ai-Thinker (ESP-01S form factor)',
  category: 'Sensors & Modules',
  art: 'ESP32 WiFi Module.svg',
  artDir: 'sensors-modules',
  pitch: PITCH,
  contacts: [
    c('gnd', 'GND', '1', 'gnd', e01Top[0], 'top'),
    c('gpio2', 'GPIO2', '2', 'signal', e01Top[1], 'top', 'GPIO2, UART1 TX; must be high at boot'),
    c('gpio0', 'GPIO0', '3', 'signal', e01Top[2], 'top', 'GPIO0; low at boot = flash (programming) mode'),
    c('rxd', 'RXD', '4', 'signal', e01Top[3], 'top', 'UART0 RX (GPIO3)'),
    c('txd', 'TXD', '5', 'signal', e01Bottom[0], 'bottom', 'UART0 TX (GPIO1)'),
    c('en', 'EN', '6', 'signal', e01Bottom[1], 'bottom', 'chip enable (CH_PD), active high'),
    c('rst', 'RST', '7', 'signal', e01Bottom[2], 'bottom', 'reset, active low'),
    c('vcc', 'VCC', '8', 'power', e01Bottom[3], 'bottom', '3.3 V supply only (5 V damages the module)'),
  ],
  block: { left: ['vcc', 'gnd', 'en', 'rst'], right: ['txd', 'rxd', 'gpio0', 'gpio2'], centre: 'ESP8266' },
  description: {
    board:
      'ESP-01S Wi-Fi module (ESP8266, module illustration) with its 2 × 4 header as connection points: GND, GPIO2, GPIO0, RXD (chip-side row) and TXD, EN, RST, VCC (edge row), per the ESP8266-01S datasheet. 3.3 V only. The two header rows are not breadboard-friendly: attach it to a breadboard explicitly if needed.',
    block: 'ESP-01S Wi-Fi module (ESP8266) as a block diagram: the same eight contacts, names and anchors as the module illustration.',
  },
  keywords: ['ESP-01', 'ESP-01S', 'ESP8266', 'ESP8266-01', 'Wi-Fi', 'WiFi', 'wireless', 'Ai-Thinker', 'UART', 'module'],
};

// ── MPU6050 6-axis IMU module (GY-521 form factor) ── one straight 8-pin header at the bottom
// edge, pads at translate(23.6 + 25.4 k, 146) in the artwork, names as printed above them.
const mpu = Array.from({ length: 8 }, (_, i) => ({ x: Math.round((23.6 + PITCH * i) * 10) / 10, y: 146 }));
export const MPU6050_MODULE: DevProduct = {
  key: 'mpu6050-module',
  product: 'MPU6050 Accelerometer + Gyroscope Module (I2C)',
  manufacturer: 'Generic (GY-521 form factor)',
  category: 'Sensors & Modules',
  art: 'MPU6050.svg',
  artDir: 'sensors-modules',
  pitch: PITCH,
  seat: true,
  contacts: [
    c('vcc', 'VCC', '1', 'power', mpu[0], 'bottom', 'supply, 3.3–5 V (on-board 3.3 V regulator on GY-521 boards)'),
    c('gnd', 'GND', '2', 'gnd', mpu[1], 'bottom'),
    c('scl', 'SCL', '3', 'signal', mpu[2], 'bottom', 'I2C clock'),
    c('sda', 'SDA', '4', 'signal', mpu[3], 'bottom', 'I2C data'),
    c('xda', 'XDA', '5', 'signal', mpu[4], 'bottom', 'auxiliary I2C data (external sensors)'),
    c('xcl', 'XCL', '6', 'signal', mpu[5], 'bottom', 'auxiliary I2C clock (external sensors)'),
    c('ad0', 'AD0', '7', 'signal', mpu[6], 'bottom', 'I2C address select: low = 0x68, high = 0x69'),
    c('int', 'INT', '8', 'signal', mpu[7], 'bottom', 'interrupt output'),
  ],
  block: { left: ['vcc', 'gnd', 'ad0', 'int'], right: ['scl', 'sda', 'xcl', 'xda'], centre: 'MPU-6050' },
  description: {
    board:
      'MPU6050 3-axis accelerometer + 3-axis gyroscope module (module illustration) with its eight-pin header as connection points: VCC, GND, SCL, SDA, XDA, XCL, AD0 and INT, as printed on the module, 2.54 mm pitch. Its single header row can be inserted into a breadboard.',
    block: 'MPU6050 accelerometer + gyroscope module as a block diagram: VCC, GND, the I2C bus (SCL, SDA), auxiliary I2C (XCL, XDA), AD0 and INT, the same anchors as the module illustration.',
  },
  keywords: ['MPU6050', 'MPU-6050', 'GY-521', 'IMU', 'accelerometer', 'gyroscope', 'gyro', 'motion', 'sensor', 'I2C', 'module'],
};

// ── AD9833 DDS signal generator module ── right-angle 5-pin header on the right edge (the gold
// pins, rect x 316…360, y = 172 + 25.4 k, h 6) and two SMA connectors at the top (sockets: contact =
// the SMA centre pin, circle at (56, 33) and (212, 33)). v0.9.12: the header contact is the outer
// tip of each protruding pin, (360, 175 + 25.4 k), no longer the middle of the exposed pin (338).
const dds = [175, 200.4, 225.8, 251.2, 276.6].map((y) => ({ x: 360, y }));
export const AD9833_MODULE: DevProduct = {
  key: 'ad9833-module',
  product: 'AD9833 DDS Signal Generator Module (SPI)',
  manufacturer: 'Generic',
  category: 'Sensors & Modules',
  art: 'AD9833.svg',
  artDir: 'sensors-modules',
  pitch: PITCH,
  contacts: [
    c('fsync', 'SFY', '1', 'signal', dds[0], 'right', 'FSYNC: SPI frame sync / chip select, active low'),
    c('sclk', 'CLK', '2', 'signal', dds[1], 'right', 'SCLK: SPI clock'),
    c('sdata', 'DAT', '3', 'signal', dds[2], 'right', 'SDATA: SPI data in (MOSI)'),
    c('gnd', 'GND', '4', 'gnd', dds[3], 'right'),
    c('vcc', 'VCC', '5', 'power', dds[4], 'right', 'supply, 2.3–5.5 V'),
    c('mclk', 'MCLK', '', 'signal', { x: 56, y: 33 }, 'top', 'SMA: master clock (on-board 25 MHz oscillator)'),
    c('vout', 'VOUT', '', 'analog', { x: 212, y: 33 }, 'top', 'SMA: waveform output (sine, triangle or square)'),
  ],
  block: { left: ['vcc', 'gnd', 'mclk'], right: ['fsync', 'sclk', 'sdata', 'vout'], centre: 'AD9833' },
  description: {
    board:
      'AD9833 DDS signal generator module (module illustration): the right-angle header SFY (FSYNC), CLK, DAT, GND and VCC, as printed on the module, and the MCLK and VOUT SMA connectors are connection points. Attach it to a breadboard explicitly if needed.',
    block: 'AD9833 DDS signal generator module as a block diagram: VCC, GND, the SPI interface (FSYNC, SCLK, SDATA), MCLK and VOUT, the same anchors as the module illustration.',
  },
  keywords: ['AD9833', 'DDS', 'signal generator', 'function generator', 'waveform', 'sine', 'oscillator', 'SPI', 'SMA', 'module'],
};

// ── HC-SR04 ultrasonic distance sensor ── one straight 4-pin header at the bottom edge, pads at
// circle (187 + 25.4 k, 185) in the artwork, names as printed above them.
const sr04 = [187, 212.4, 237.8, 263.2].map((x) => ({ x, y: 185 }));
export const HC_SR04: DevProduct = {
  key: 'hc-sr04',
  product: 'HC-SR04 Ultrasonic Distance Sensor',
  manufacturer: 'Generic',
  category: 'Sensors & Modules',
  art: 'HC-SR04.svg',
  artDir: 'sensors-modules',
  pitch: PITCH,
  seat: true,
  contacts: [
    c('vcc', 'VCC', '1', 'power', sr04[0], 'bottom', 'supply, 5 V'),
    c('trig', 'TRIG', '2', 'signal', sr04[1], 'bottom', 'trigger input: a 10 µs high pulse starts a measurement'),
    c('echo', 'ECHO', '3', 'signal', sr04[2], 'bottom', 'echo output: high for the round-trip time of the pulse (5 V level)'),
    c('gnd', 'GND', '4', 'gnd', sr04[3], 'bottom'),
  ],
  block: { left: ['vcc', 'gnd'], right: ['trig', 'echo'], centre: 'HC-SR04' },
  description: {
    board:
      'HC-SR04 ultrasonic distance sensor (module illustration) with its four-pin header as connection points: VCC, TRIG, ECHO and GND, as printed on the module, 2.54 mm pitch. Its single header row can be inserted into a breadboard.',
    block: 'HC-SR04 ultrasonic distance sensor as a block diagram: VCC, GND, TRIG and ECHO, the same anchors as the module illustration.',
  },
  keywords: ['HC-SR04', 'SR04', 'ultrasonic', 'distance', 'range', 'sonar', 'sensor', 'module'],
};

// ── AD8232 ECG module ── the artwork is in millimetres (pitch 2.54). Six-pin header at the bottom
// edge (housing rect x = 10.65 + 2.54 k, w 1.3, y 27.7, h 2.0; metal leg path M x 29 V 34.8).
// v0.9.12: the contact is the outer tip of each protruding leg, (11.3 + 2.54 k, 34.8), no longer
// the housing centre (y 28.7).
const ecg = [11.3, 13.84, 16.38, 18.92, 21.46, 24].map((x) => ({ x, y: 34.8 }));
export const AD8232_MODULE: DevProduct = {
  key: 'ad8232-module',
  product: 'AD8232 ECG Heart Rate Monitor Module',
  manufacturer: 'Generic',
  category: 'Sensors & Modules',
  art: 'AD8232.svg',
  artDir: 'sensors-modules',
  pitch: 2.54,
  seat: true,
  contacts: [
    c('gnd', 'GND', '1', 'gnd', ecg[0], 'bottom'),
    c('3v3', '3.3V', '2', 'power', ecg[1], 'bottom', 'supply, 3.3 V'),
    c('output', 'OUTPUT', '3', 'analog', ecg[2], 'bottom', 'analog ECG signal output (to an ADC input)'),
    c('lo-minus', 'LO-', '4', 'signal', ecg[3], 'bottom', 'leads-off detection output (LO−)'),
    c('lo-plus', 'LO+', '5', 'signal', ecg[4], 'bottom', 'leads-off detection output (LO+)'),
    c('sdn', 'SDN', '6', 'signal', ecg[5], 'bottom', 'shutdown input, active low'),
  ],
  block: { left: ['3v3', 'gnd', 'sdn'], right: ['output', 'lo-minus', 'lo-plus'], centre: 'AD8232' },
  description: {
    board:
      'AD8232 ECG (heart rate) monitor module (module illustration) with its six-pin header as connection points: GND, 3.3V, OUTPUT, LO-, LO+ and SDN, as printed on the module, 2.54 mm pitch. The electrode jack and pads are not connection points. Its single header row can be inserted into a breadboard.',
    block: 'AD8232 ECG (heart rate) monitor module as a block diagram: 3.3V, GND, SDN, the analog OUTPUT and the LO- / LO+ leads-off outputs, the same anchors as the module illustration.',
  },
  keywords: ['AD8232', 'ECG', 'EKG', 'heart rate', 'heart', 'electrocardiogram', 'biomedical', 'sensor', 'module'],
};

// ── AD8221 EMG module ── the artwork is in millimetres (pitch 2.54). Five header pins at the
// bottom edge, three on the left (supply) and two on the right (output), one empty pitch between
// them (housing rect x = 8.35 / 10.89 / 13.43 / 18.51 / 21.05, w 1.3, y 30, h 2.0; metal leg path
// M x 31.3 V 38). v0.9.12: the contact is the outer tip of each leg, (x, 38), no longer the
// housing centre (y 31).
const emg = [9, 11.54, 14.08, 19.16, 21.7].map((x) => ({ x, y: 38 }));
export const AD8221_MODULE: DevProduct = {
  key: 'ad8221-module',
  product: 'AD8221 EMG Muscle Sensor Module',
  manufacturer: 'Generic',
  category: 'Sensors & Modules',
  art: 'AD8221.svg',
  artDir: 'sensors-modules',
  pitch: 2.54,
  seat: true,
  contacts: [
    c('vs-plus', '+VS', '1', 'power', emg[0], 'bottom', 'positive supply, +9 V'),
    c('gnd', 'GND', '2', 'gnd', emg[1], 'bottom', 'supply ground'),
    c('vs-minus', '-VS', '3', 'negative', emg[2], 'bottom', 'negative supply, −9 V'),
    c('sig', 'SIG', '4', 'analog', emg[3], 'bottom', 'amplified EMG signal output'),
    c('gnd-out', 'GND', '5', 'gnd', emg[4], 'bottom', 'signal ground'),
  ],
  block: { left: ['vs-plus', 'gnd', 'vs-minus'], right: ['sig', 'gnd-out'], centre: 'AD8221' },
  description: {
    board:
      'AD8221 EMG (muscle) sensor module (module illustration) with its five header pins as connection points: +VS, GND and -VS (±9 V supply) on the left, SIG and GND (output) on the right, 2.54 mm pitch. The electrode jack is not a connection point. Its header row can be inserted into a breadboard.',
    block: 'AD8221 EMG (muscle) sensor module as a block diagram: the ±9 V supply (+VS, GND, -VS), the SIG output and its GND, the same anchors as the module illustration.',
  },
  keywords: ['AD8221', 'EMG', 'electromyography', 'muscle', 'instrumentation amplifier', 'biomedical', 'sensor', 'module'],
};

// ── MAX30102 pulse oximeter / heart rate module ── two rows of four through-hole pads (no pins
// drawn), circle centres x = 100 + 40 k, y = 207 (lower row) and 43 (upper row); 40 artwork units
// = 2.54 mm. The rows are 4.1 pitches apart, so the upper row sits at its exact (off-grid)
// position. Two parallel rows would short in breadboard strips: attach only, no seat.
const oxLow = [100, 140, 180, 220].map((x) => ({ x, y: 207 }));
const oxHigh = [100, 140, 180, 220].map((x) => ({ x, y: 43 }));
export const MAX30102_MODULE: DevProduct = {
  key: 'max30102-module',
  product: 'MAX30102 Pulse Oximeter and Heart Rate Sensor Module',
  manufacturer: 'Generic',
  category: 'Sensors & Modules',
  art: 'MAX30102.svg',
  artDir: 'sensors-modules',
  pitch: 40,
  contacts: [
    c('gnd', 'GND', '1', 'gnd', oxLow[0], 'bottom'),
    c('scl', 'SCL', '2', 'signal', oxLow[1], 'bottom', 'I2C clock'),
    c('sda', 'SDA', '3', 'signal', oxLow[2], 'bottom', 'I2C data'),
    c('vin', 'VIN', '4', 'power', oxLow[3], 'bottom', 'supply, 3.3 V or 5 V'),
    c('int', 'INT', '5', 'signal', oxHigh[0], 'top', 'interrupt output, active low'),
    c('ird', 'IRD', '6', 'signal', oxHigh[1], 'top', 'IR LED driver (IR_DRV)'),
    c('rd', 'RD', '7', 'signal', oxHigh[2], 'top', 'red LED driver (R_DRV)'),
    c('gnd-2', 'GND', '8', 'gnd', oxHigh[3], 'top'),
  ],
  block: { left: ['vin', 'gnd', 'gnd-2'], right: ['scl', 'sda', 'int', 'ird', 'rd'], centre: 'MAX30102' },
  description: {
    board:
      'MAX30102 pulse oximeter and heart rate sensor module (module illustration) with its eight through-hole pads as connection points: GND, SCL, SDA, VIN (lower row) and INT, IRD, RD, GND (upper row), component side up, 2.54 mm pitch. The two rows are not breadboard-friendly: attach it to a breadboard explicitly if needed.',
    block: 'MAX30102 pulse oximeter and heart rate sensor module as a block diagram: VIN, both GND pins, the I2C bus (SCL, SDA), INT and the IRD / RD LED driver pins, the same anchors as the module illustration.',
  },
  keywords: ['MAX30102', 'pulse oximeter', 'oximeter', 'SpO2', 'heart rate', 'pulse', 'biomedical', 'optical', 'I2C', 'sensor', 'module'],
};

export const DEV_PRODUCTS: DevProduct[] = [ARDUINO_UNO, ESP32_S3_DEVKIT, XIAO_ESP32S3, SSD1306_OLED, ST7789_LCD, MICROSD_MODULE, ESP01S_MODULE, MPU6050_MODULE, AD9833_MODULE, HC_SR04, AD8232_MODULE, AD8221_MODULE, MAX30102_MODULE];

export const boardViewId = (p: DevProduct) => `${p.key}-board`;
export const blockId = (p: DevProduct) => `${p.key}-block`;
