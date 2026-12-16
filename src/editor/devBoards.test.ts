// v0.9.3: Standard Library development boards and display modules (Arduino Uno R3,
// ESP32-S3-DevKitC-1, XIAO ESP32S3, SSD1306, ST7789): pin maps, artwork contacts, both
// representations, colours, label defaults, attachment and swapping.
import { describe, expect, it } from 'vitest';
import type { SymbolDef } from '../types';
import { checkSymbolFile } from '../library/symbolCheck';
import { parseSymbolFile } from '../library/symbolFiles';
import { libraryOfPath } from '../library/official';
import { CATEGORIES } from '../library/builtin/symbols';
import { standardCategory } from '../library/useLibrary';
import { isAttachable, isMountable } from '../library/breadboard';
import {
  ARDUINO_UNO,
  CONTACT_COLORS,
  DEV_PRODUCTS,
  ESP32_S3_DEVKIT,
  SSD1306_OLED,
  ST7789_LCD,
  XIAO_ESP32S3,
  blockId,
  boardViewId,
  type DevProduct,
} from '../library/devboards/pinmaps';
import { addComponent, createComponent, emptyDoc, swapSymbol } from './tools/docOps';
import { pinWorldPositions } from './geometry/bounds';
import { pinLabelsShown } from './instruments';

const RAW = Object.fromEntries(
  Object.entries(import.meta.glob('/public/library/**/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>).map(
    ([k, v]) => [k.replace(/^\/public\/library\//, ''), v],
  ),
);
const ART = Object.fromEntries(
  Object.entries(import.meta.glob(['/public/library/symbols/other/*.svg', '/public/library/symbols/sensors-modules/*.svg'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>).map(
    ([k, v]) => [k.replace(/^\/public\/library\/symbols\//, ''), v],
  ),
);
const artOf = (p: DevProduct) => ART[`${p.artDir ?? 'other'}/${p.art}`];
const folder = (p: DevProduct) => ({ 'Display Modules': 'display-modules', 'Development Boards': 'development-boards', 'Sensors & Modules': 'sensors-modules' })[p.category];
const path = (p: DevProduct, kind: 'board' | 'block') => `symbols/${folder(p)}/${p.key}-${kind}.symbol.json`;
const load = (p: DevProduct, kind: 'board' | 'block'): SymbolDef => parseSymbolFile(RAW[path(p, kind)]);
const manifest = JSON.parse(RAW['manifest.json']) as { symbols: { id: string; path: string; category: string }[] };

/** Contact centres drawn in an artwork file: <circle cx cy> and <g transform="translate(x, y)">. */
function drawnContacts(svg: string): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const m of svg.matchAll(/<circle\b[^>]*\bcx="([\d.]+)"[^>]*\bcy="([\d.]+)"/g)) out.push({ x: +m[1], y: +m[2] });
  for (const m of svg.matchAll(/translate\(([\d.]+),\s*([\d.]+)\)/g)) out.push({ x: +m[1], y: +m[2] });
  // v0.9.10: exposed header pins drawn as rects (AD9833 right-angle header): their centres.
  for (const m of svg.matchAll(/<rect\b[^>]*\bx="([\d.]+)"[^>]*\by="([\d.]+)"[^>]*\bwidth="([\d.]+)"[^>]*\bheight="([\d.]+)"/g)) out.push({ x: +m[1] + +m[3] / 2, y: Math.round((+m[2] + +m[4] / 2) * 1000) / 1000 });
  return out;
}

describe('pin maps and artwork', () => {
  for (const p of DEV_PRODUCTS) {
    it(`${p.product}: every contact is a contact drawn in the supplied artwork`, () => {
      const svg = artOf(p);
      expect(svg, p.art).toBeTruthy();
      const drawn = drawnContacts(svg);
      for (const ct of p.contacts) expect(drawn.some((d) => Math.abs(d.x - ct.at.x) < 1e-6 && Math.abs(d.y - ct.at.y) < 1e-6), `${ct.id} at ${ct.at.x}, ${ct.at.y}`).toBe(true);
      expect(new Set(p.contacts.map((c) => c.id)).size).toBe(p.contacts.length);
    });
  }

  it('Arduino Uno R3: datasheet header order, separate GND contacts, real header gap', () => {
    const top = ARDUINO_UNO.contacts.filter((c) => c.edge === 'top').sort((a, b) => a.at.x - b.at.x);
    expect(top.map((c) => c.name)).toEqual(['SCL', 'SDA', 'AREF', 'GND', 'D13', 'D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0']);
    expect(top.map((c) => c.number)).toEqual(Array.from({ length: 18 }, (_, i) => `JD${18 - i}`));
    const bottom = ARDUINO_UNO.contacts.filter((c) => c.edge === 'bottom').sort((a, b) => a.at.x - b.at.x);
    expect(bottom.map((c) => c.name)).toEqual(['NC', 'IOREF', 'RESET', '3V3', '5V', 'GND', 'GND', 'VIN', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5']);
    expect(bottom.map((c) => c.number)).toEqual(Array.from({ length: 14 }, (_, i) => `JA${i + 1}`));
    expect(ARDUINO_UNO.contacts.filter((c) => c.name === 'GND').map((c) => c.id)).toEqual(['gnd-3', 'gnd-1', 'gnd-2']);
    // D8 → D7 and VIN → A0 are wider than one pitch, as drawn.
    const x = (id: string) => ARDUINO_UNO.contacts.find((c) => c.id === id)!.at.x;
    expect(x('d7') - x('d8')).toBeCloseTo(43.4, 6);
    expect(x('a0') - x('vin')).toBeCloseTo(48.2, 6);
  });

  it('ESP32-S3-DevKitC-1: J1 and J3 exactly as the Espressif tables', () => {
    const names = (h: string) => ESP32_S3_DEVKIT.contacts.filter((c) => c.number.startsWith(`${h}-`)).map((c) => c.name);
    expect(names('J1')).toEqual(['3V3', '3V3', 'RST', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO15', 'GPIO16', 'GPIO17', 'GPIO18', 'GPIO8', 'GPIO3', 'GPIO46', 'GPIO9', 'GPIO10', 'GPIO11', 'GPIO12', 'GPIO13', 'GPIO14', '5V', 'GND']);
    expect(names('J3')).toEqual(['GND', 'TX', 'RX', 'GPIO1', 'GPIO2', 'GPIO42', 'GPIO41', 'GPIO40', 'GPIO39', 'GPIO38', 'GPIO37', 'GPIO36', 'GPIO35', 'GPIO0', 'GPIO45', 'GPIO48', 'GPIO47', 'GPIO21', 'GPIO20', 'GPIO19', 'GND', 'GND']);
    const alt = (n: string) => ESP32_S3_DEVKIT.contacts.find((c) => c.name === n)?.alt ?? '';
    expect(alt('TX')).toMatch(/GPIO43/);
    expect(alt('RX')).toMatch(/GPIO44/);
    expect(alt('GPIO20')).toMatch(/USB D\+/);
    expect(alt('GPIO19')).toMatch(/USB D−/);
  });

  it('XIAO ESP32S3: D0 = GPIO1 … D10 = GPIO9 (never the ESP32-C6 map)', () => {
    const gpio = (d: number) => XIAO_ESP32S3.contacts.find((c) => c.id === `d${d}`)!.alt!.split(',')[0];
    expect(Array.from({ length: 11 }, (_, d) => gpio(d))).toEqual(['GPIO1', 'GPIO2', 'GPIO3', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO43', 'GPIO44', 'GPIO7', 'GPIO8', 'GPIO9']);
    expect(XIAO_ESP32S3.contacts.map((c) => c.name).sort()).toEqual(['3V3', '5V', 'D0', 'D1', 'D10', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'GND']);
    expect(JSON.stringify(XIAO_ESP32S3)).not.toMatch(/C6/);
  });

  it('display modules: SSD1306 is I2C (4 pins), ST7789 is SPI (8 pins, no I2C)', () => {
    const order = (p: DevProduct) => [...p.contacts].sort((a, b) => a.at.x - b.at.x).map((c) => c.name);
    expect(order(SSD1306_OLED)).toEqual(['GND', 'VCC', 'SCL', 'SDA']);
    expect(order(ST7789_LCD)).toEqual(['GND', 'VCC', 'SCL', 'SDA', 'RES', 'DC', 'CS', 'BLK']);
    expect(ST7789_LCD.contacts.some((c) => /I2C/.test(c.alt ?? ''))).toBe(false);
    const group = (p: DevProduct, id: string) => p.contacts.find((c) => c.id === id)!.group;
    expect([group(SSD1306_OLED, 'gnd'), group(SSD1306_OLED, 'vcc'), group(SSD1306_OLED, 'scl'), group(SSD1306_OLED, 'sda')]).toEqual(['gnd', 'power', 'signal', 'signal']);
    expect(CONTACT_COLORS.gnd).toBe('#111111');
    expect(CONTACT_COLORS.power).toBe('#dc2626');
    expect(CONTACT_COLORS.signal).toBe('#16a34a');
  });
});

describe('published symbols', () => {
  for (const p of DEV_PRODUCTS) {
    it(`${p.product}: Board View anchors and dots exactly on the drawn contacts`, () => {
      const raw = RAW[path(p, 'board')];
      expect(checkSymbolFile(JSON.parse(raw)).errors ?? []).toEqual([]);
      const sym = load(p, 'board');
      expect(sym.id).toBe(boardViewId(p));
      expect(sym.category).toBe(p.category);
      expect(sym.instrument?.type).toBe('board');
      expect(sym.instrument?.pinLabels).toEqual({ names: false, numbers: false });
      // One uniform scale: 2.54 mm (25.4 artwork units) = one grid step.
      const k = 10 / p.pitch;
      const o = p.contacts[0].at;
      const p0 = sym.pins.find((q) => q.id === p.contacts[0].id)!;
      expect(Math.abs(p0.x % 10)).toBe(0);
      expect(Math.abs(p0.y % 10)).toBe(0);
      for (const ct of p.contacts) {
        const q = sym.pins.find((x) => x.id === ct.id)!;
        expect(q.name).toBe(ct.name);
        expect(q.x).toBeCloseTo(p0.x + k * (ct.at.x - o.x), 2);
        expect(q.y).toBeCloseTo(p0.y + k * (ct.at.y - o.y), 2);
        const dot = new RegExp(`<circle cx="${q.x}" cy="${q.y}" r="[\\d.]+" fill="${ct.group === 'nc' ? '#ffffff' : CONTACT_COLORS[ct.group]}"`);
        expect(sym.instrument?.terminals, ct.id).toMatch(dot);
      }
      // The body is the artwork as authored (one scale + translate), never redrawn.
      expect(sym.body).toMatch(new RegExp(`matrix\\(${k.toFixed(6).replace(/0+$/, '')}[\\d]* 0 0 `));
      // v0.9.4: a single straight header row (microSD module) is its insertion footprint; every
      // other product (two-row or irregular headers, ESP-01S included) only attaches explicitly.
      expect(sym.instrument?.mountPins).toEqual(p.seat ? p.contacts.map((ct) => ct.id) : undefined);
      expect(isAttachable(sym)).toBe(true);
      expect(isMountable(sym)).toBe(!!p.seat);
    });

    it(`${p.product}: Block Diagram has the same contacts, on the grid, labels shown`, () => {
      const raw = RAW[path(p, 'block')];
      expect(checkSymbolFile(JSON.parse(raw)).errors ?? []).toEqual([]);
      const block = load(p, 'block');
      const board = load(p, 'board');
      expect(block.id).toBe(blockId(p));
      expect(block.representation).toBe('block');
      expect(block.pins.map((q) => q.id).sort()).toEqual(board.pins.map((q) => q.id).sort());
      for (const q of block.pins) {
        expect(Math.abs(q.x % 10), q.id).toBe(0);
        expect(Math.abs(q.y % 10), q.id).toBe(0);
        expect(q.name).toBe(board.pins.find((b) => b.id === q.id)!.name);
      }
      expect(block.instrument?.pinLabels).toEqual({ names: true, numbers: true });
      expect(isAttachable(block)).toBe(false);
    });
  }

  it('listed in the Standard Library under Development Boards / Display Modules / Sensors & Modules (not EIM)', () => {
    expect(CATEGORIES).toContain('Sensors & Modules');
    expect(CATEGORIES).toContain('Development Boards');
    expect(CATEGORIES).toContain('Display Modules');
    for (const p of DEV_PRODUCTS) {
      for (const kind of ['board', 'block'] as const) {
        const e = manifest.symbols.find((s) => s.path === path(p, kind));
        expect(e, path(p, kind)).toBeTruthy();
        expect(e!.category).toBe(p.category);
        expect(libraryOfPath(e!.path)).not.toBe('eim');
        expect(standardCategory(load(p, kind))).toBe(p.category);
      }
    }
  });

  it('pin names hidden on Board Views, shown on Block Diagrams; swapping keeps the wires', () => {
    const board = load(ARDUINO_UNO, 'board');
    const block = load(ARDUINO_UNO, 'block');
    const syms: Record<string, SymbolDef> = { [board.id]: board, [block.id]: block };
    let doc = emptyDoc();
    const c = createComponent(doc, board, { x: 0, y: 0 });
    doc = addComponent(doc, c, board);
    expect(pinLabelsShown(c, board)).toEqual({ names: false, numbers: false });
    expect(pinLabelsShown(c, block)).toEqual({ names: true, numbers: true });
    const at = (sym: SymbolDef, comp: typeof c) => pinWorldPositions(comp, sym)[sym.pins.findIndex((q) => q.id === 'd13')];
    const d13 = at(board, c);
    doc = { ...doc, wires: [{ id: 'w1', a: { x: d13.x, y: d13.y }, b: { x: d13.x, y: d13.y - 40 } }] };
    const swapped = swapSymbol(doc, [c.id], block, (id) => syms[id]);
    const c2 = swapped.components.find((x) => x.id === c.id)!;
    expect(c2.symbolId).toBe(block.id);
    const d13b = at(block, c2);
    const w = swapped.wires.find((x) => x.id === 'w1') ?? swapped.wires[0];
    expect([w.a, w.b].some((e) => Math.abs(e.x - d13b.x) < 1e-6 && Math.abs(e.y - d13b.y) < 1e-6)).toBe(true);
  });
});

describe('MPU6050 and AD9833 modules (v0.9.10)', () => {
  const byKey = (k: string) => DEV_PRODUCTS.find((p) => p.key === k)!;
  it('MPU6050: the eight printed names in order, one straight seatable row on the grid', () => {
    const p = byKey('mpu6050-module');
    expect(p.contacts.map((c) => c.name)).toEqual(['VCC', 'GND', 'SCL', 'SDA', 'XDA', 'XCL', 'AD0', 'INT']);
    const sym = load(p, 'board');
    const ys = new Set(sym.pins.map((q) => q.y));
    expect(ys.size).toBe(1);
    expect(sym.pins.map((q) => q.x)).toEqual(sym.pins.map((_, i) => sym.pins[0].x + 10 * i));
    expect(sym.instrument?.mountPins).toEqual(p.contacts.map((c) => c.id));
  });
  it('AD9833: the right-angle (gold) header SFY, CLK, DAT, GND, VCC plus the MCLK / VOUT SMA connectors', () => {
    const p = byKey('ad9833-module');
    expect(p.contacts.map((c) => c.name)).toEqual(['SFY', 'CLK', 'DAT', 'GND', 'VCC', 'MCLK', 'VOUT']);
    const sym = load(p, 'board');
    const header = sym.pins.slice(0, 5);
    // One vertical column at the 2.54 mm pitch, on the grid, top to bottom as printed.
    expect(new Set(header.map((q) => q.x)).size).toBe(1);
    expect(header.map((q) => q.y)).toEqual(header.map((_, i) => header[0].y + 10 * i));
    for (const q of header) expect([q.x % 10, q.y % 10].map(Math.abs)).toEqual([0, 0]);
    // Header names go to the right of the artwork, horizontally (hidden by default).
    const names = (sym.texts ?? []).filter((t) => t.role === 'pin-name' && ['SFY', 'CLK', 'DAT', 'GND', 'VCC'].includes(t.text));
    expect(names.every((t) => !t.vertical && t.anchor === 'start' && t.x > sym.bounds.x + sym.bounds.w)).toBe(true);
    expect(sym.instrument?.mountPins).toBeUndefined();
    expect(load(p, 'block').pins.map((q) => q.id).sort()).toEqual(['fsync', 'gnd', 'mclk', 'sclk', 'sdata', 'vcc', 'vout']);
  });
});

describe('HC-SR04, AD8232 and AD8221 modules (v0.9.11)', () => {
  const byKey = (k: string) => DEV_PRODUCTS.find((p) => p.key === k)!;
  // Left → right along the bottom header, as printed (HC-SR04) or as the EIM Academy figures show.
  const row = (k: string) => {
    const p = byKey(k);
    const sym = load(p, 'board');
    expect(new Set(sym.pins.map((q) => q.y)).size).toBe(1);
    for (const q of sym.pins) expect([q.x % 10, q.y % 10].map(Math.abs)).toEqual([0, 0]);
    expect(sym.instrument?.mountPins).toEqual(p.contacts.map((c) => c.id));
    expect(load(p, 'block').pins.map((q) => q.id).sort()).toEqual(p.contacts.map((c) => c.id).sort());
    return [...sym.pins].sort((a, b) => a.x - b.x);
  };
  it('all three are Standard Library Sensors & Modules without EIM branding', () => {
    for (const k of ['hc-sr04', 'ad8232-module', 'ad8221-module']) {
      const p = byKey(k);
      expect(p.category).toBe('Sensors & Modules');
      expect(`${p.product} ${p.manufacturer}`).not.toMatch(/EIM/i);
      expect(p.artDir).toBe('sensors-modules'); // symbols/sensors-modules/: Standard Library, not eim/
    }
  });
  it('HC-SR04: VCC, TRIG, ECHO, GND at 2.54 mm', () => {
    const pins = row('hc-sr04');
    expect(pins.map((q) => q.name)).toEqual(['VCC', 'TRIG', 'ECHO', 'GND']);
    expect(pins.map((q) => q.x - pins[0].x)).toEqual([0, 10, 20, 30]);
  });
  it('AD8232: GND, 3.3V, OUTPUT, LO-, LO+, SDN at 2.54 mm; no electrode contacts', () => {
    const pins = row('ad8232-module');
    expect(pins.map((q) => q.name)).toEqual(['GND', '3.3V', 'OUTPUT', 'LO-', 'LO+', 'SDN']);
    expect(pins.map((q) => q.x - pins[0].x)).toEqual([0, 10, 20, 30, 40, 50]);
  });
  it('AD8221: +VS, GND, -VS, then one empty pitch, SIG, GND; -VS is blue', () => {
    const pins = row('ad8221-module');
    expect(pins.map((q) => q.name)).toEqual(['+VS', 'GND', '-VS', 'SIG', 'GND']);
    expect(pins.map((q) => q.x - pins[0].x)).toEqual([0, 10, 20, 40, 50]);
    expect(byKey('ad8221-module').contacts.find((c) => c.id === 'vs-minus')!.group).toBe('negative');
    expect(CONTACT_COLORS.negative).toBe('#2563eb');
  });
});
