// v0.9.4: microSD and ESP-01S modules (Sensors & Modules), refined microphone and buzzer artwork.
import { describe, expect, it } from 'vitest';
import type { ComponentInstance, SchematicDoc, SymbolDef } from '../types';
import { parseSymbolFile } from '../library/symbolFiles';
import { resolveSymbol } from '../library/registry';
import { ESP01S_MODULE, MICROSD_MODULE } from '../library/devboards/pinmaps';
import { isAttachable, isMountable } from '../library/breadboard';
import { addComponent, createComponent, emptyDoc, rotateItems, translateItems } from './tools/docOps';
import { settleMounts } from './tools/breadboard';
import { pinWorldPositions } from './geometry/bounds';

/** World position of a pin by id. */
const pinAt = (c: ComponentInstance, sym: SymbolDef, id: string) => pinWorldPositions(c, sym)[sym.pins.findIndex((p) => p.id === id)];

const RAW = Object.fromEntries(
  Object.entries(import.meta.glob('/public/library/**/*.{json,svg}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>).map(
    ([k, v]) => [k.replace(/^\/public\/library\//, ''), v],
  ),
);
const load = (key: string): SymbolDef => parseSymbolFile(RAW[`symbols/sensors-modules/${key}.symbol.json`]);
const syms: Record<string, SymbolDef> = {};
const getSym = (id: string) => syms[id] ?? resolveSymbol(id);
function place(doc: SchematicDoc, sym: SymbolDef, at: { x: number; y: number }, o: Partial<ComponentInstance> = {}) {
  syms[sym.id] = sym;
  const c = { ...createComponent(doc, sym, at), ...o };
  return { doc: addComponent(doc, c, sym), c };
}

describe('ESP-01S (ESP8266) pinout, from the datasheet', () => {
  const board = load('esp-01s-board');
  it('rows as on the component side with the antenna at the top', () => {
    const at = (id: string) => board.pins.find((p) => p.id === id)!;
    const upper = [...board.pins].filter((p) => p.y === at('gnd').y).sort((a, b) => a.x - b.x).map((p) => p.name);
    const lower = [...board.pins].filter((p) => p.y === at('vcc').y).sort((a, b) => a.x - b.x).map((p) => p.name);
    expect(upper).toEqual(['GND', 'GPIO2', 'GPIO0', 'RXD']);
    expect(lower).toEqual(['TXD', 'EN', 'RST', 'VCC']);
    // The chip-side row is nearer the antenna (top); 2.54 mm = 10 units both ways.
    expect(at('gnd').y).toBeLessThan(at('vcc').y);
    expect(at('vcc').y - at('gnd').y).toBe(10);
    expect(board.pins.map((p) => p.number)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    // Pin 1 = GND is the square pad drawn in the artwork.
    expect(RAW['symbols/sensors-modules/ESP32 WiFi Module.svg']).toMatch(/translate\(35\.9, 196\.6\)">\s*<rect/);
    expect(ESP01S_MODULE.contacts[0]).toMatchObject({ id: 'gnd', at: { x: 35.9, y: 196.6 } });
  });
  it('power red, GND black, signals green; no insertion footprint (two rows), attach only', () => {
    expect(board.instrument!.terminals).toMatch(/fill="#dc2626"/);
    expect((board.instrument!.terminals!.match(/fill="#16a34a"/g) ?? []).length).toBe(6);
    expect(board.instrument!.mountPins).toBeUndefined();
    expect(isMountable(board)).toBe(false);
    expect(isAttachable(board)).toBe(true);
  });
  it('Board View and Block Diagram share ids and names', () => {
    const block = load('esp-01s-block');
    const by = (s: SymbolDef) => s.pins.map((p) => `${p.id}:${p.name}`).sort();
    expect(by(block)).toEqual(by(board));
    expect(isAttachable(block)).toBe(false);
  });
});

describe('microSD module', () => {
  const board = load('microsd-module-board');
  it('pins as printed: VCC, CS, MOSI, CLK, MISO, GND in one row at 2.54 mm', () => {
    expect(board.pins.map((p) => p.name)).toEqual(['VCC', 'CS', 'MOSI', 'CLK', 'MISO', 'GND']);
    expect(board.pins.every((p, i) => p.y === board.pins[0].y && (i === 0 || p.x - board.pins[i - 1].x === 10))).toBe(true);
    for (const n of ['VCC', 'CS', 'MOSI', 'CLK', 'MISO', 'GND']) expect(RAW['symbols/sensors-modules/SD Card Module.svg']).toContain(`>${n}</text>`);
    expect(MICROSD_MODULE.seat).toBe(true);
  });
  it('seats on a breadboard row with the existing mount system, and moves with it', () => {
    const bb = resolveSymbol('bb-half-400');
    const placed = place(emptyDoc(), bb, { x: 0, y: 0 });
    let doc = placed.doc;
    const b = placed.c;
    const a1 = pinAt(b, bb, 'A5');
    const first = board.pins[0];
    const m = place(doc, board, { x: a1.x - first.x, y: a1.y - first.y });
    doc = settleMounts(m.doc, [m.c.id], getSym);
    const mounted = doc.components.find((x) => x.id === m.c.id)!;
    expect(mounted.mount).toEqual({ board: b.id, hole: 'A5' });
    const before = pinWorldPositions(mounted, board);
    doc = translateItems(doc, new Set([b.id, m.c.id]), { x: 30, y: 20 });
    const after = pinWorldPositions(doc.components.find((x) => x.id === m.c.id)!, board);
    expect(after.map((p) => [p.x - 30, p.y - 20])).toEqual(before.map((p) => [p.x, p.y]));
  });
  it('Block Diagram: same contacts, labels shown', () => {
    const block = load('microsd-module-block');
    expect(block.pins.map((p) => p.id).sort()).toEqual(board.pins.map((p) => p.id).sort());
    expect(block.instrument!.pinLabels).toEqual({ names: true, numbers: true });
  });
});

describe('microphone and buzzer (2.5D)', () => {
  for (const id of ['bb-microphone', 'bb-buzzer']) {
    const sym = resolveSymbol(id);
    it(`${id}: footprint unchanged, a lead ends at each pin, body above the pins`, () => {
      expect(sym.pins.map((p) => [p.id, p.x, p.y])).toEqual(id === 'bb-buzzer' ? [['1', 0, 0], ['2', 30, 0]] : [['1', 0, 0], ['2', 10, 0]]);
      for (const p of sym.pins) {
        expect(sym.body).toMatch(new RegExp(`<line x1="${p.x}" y1="0" x2="${p.x}" y2="-[\\d.]+"`));
        expect(sym.body).toContain(`<circle cx="${p.x}" cy="0" r="0.9"`);
      }
      // A cylinder: an elliptical top face and a sidewall path.
      expect(sym.body).toMatch(/<ellipse /);
      expect(sym.body).toMatch(/linearGradient/);
      expect(sym.bounds.y + sym.bounds.h).toBeGreaterThanOrEqual(0.5);
      expect(sym.bounds.y).toBeLessThan(-30);
      expect(isMountable(sym)).toBe(true);
    });
    it(`${id}: still seats on the board in every rotation`, () => {
      for (const rotation of [0, 90, 180, 270] as const) {
        const bb = resolveSymbol('bb-half-400');
        const b = place(emptyDoc(), bb, { x: 0, y: 0 });
        const hole = rotation === 90 ? 'A10' : 'E10'; // 90°: the second lead points up, away from the channel
        const e10 = pinAt(b.c, bb, hole);
        const p = place(b.doc, sym, { x: e10.x, y: e10.y }, { rotation });
        const doc = settleMounts(p.doc, [p.c.id], getSym);
        expect(doc.components.find((x) => x.id === p.c.id)!.mount, String(rotation)).toEqual({ board: b.c.id, hole });
      }
    });
  }
  it('rotating keeps pins on the lead tips', () => {
    const sym = resolveSymbol('bb-buzzer');
    const { doc, c } = place(emptyDoc(), sym, { x: 0, y: 0 });
    const r = rotateItems(doc, new Set([c.id]), { x: 0, y: 0 });
    const pins = pinWorldPositions(r.components[0], sym);
    expect(Math.hypot(pins[1].x - pins[0].x, pins[1].y - pins[0].y)).toBe(30);
  });
});
