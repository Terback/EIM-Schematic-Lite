// EIM development boards: the ONE source of the 40-pin mappings. The generator script
// (scripts/eim-boards.mts) builds both representations of each board from it (Board View and
// Block Diagram), and the unit tests check the published symbol files against it.
//
// Numbering (both boards, both representations): pins 1–20 down the left side, top to bottom;
// pins 40–21 down the right side, top to bottom (pin 21 at the bottom right). Anchor ids are
// `pin-<number>`. Groups only choose the indicator colour: they never affect connectivity.

import type { IcPinSpec, IcSpec } from '../../types';

export type BoardPinGroup = 'power' | 'gnd' | 'gpio' | 'control' | 'adc-ref' | 'i2c' | 'spi';

export interface BoardPin {
  number: number;
  name: string;
  group: BoardPinGroup;
  /** Alternate functions, as metadata (tooltip). */
  alt?: string;
}

export interface BoardSpec {
  /** Product name (product label, search). */
  product: string;
  /** Pins 1–40 in number order. */
  pins: BoardPin[];
}

/** Fixed indicator colours (never themed). */
export const BOARD_PIN_COLORS: Record<BoardPinGroup, string> = {
  power: '#dc2626',
  gnd: '#111111',
  gpio: '#36a353',
  control: '#db7492',
  'adc-ref': '#ea580c',
  i2c: '#2878d0',
  spi: '#db2777',
};

const pin = (number: number, name: string, group: BoardPinGroup, alt?: string): BoardPin => ({ number, name, group, ...(alt ? { alt } : {}) });
const gp = (number: number, name: string) => pin(number, name, name === 'GND' ? 'gnd' : 'gpio');

export const STEPICO: BoardSpec = {
  product: 'STEPico',
  pins: [
    gp(1, 'GP0'), gp(2, 'GP1'), gp(3, 'GND'), gp(4, 'GP2'), gp(5, 'GP3'),
    gp(6, 'GP4'), gp(7, 'GP5'), gp(8, 'GND'), gp(9, 'GP6'), gp(10, 'GP7'),
    gp(11, 'GP8'), gp(12, 'GP9'), gp(13, 'GND'), gp(14, 'GP10'), gp(15, 'GP11'),
    gp(16, 'GP12'), gp(17, 'GP13'), gp(18, 'GND'), gp(19, 'GP14'), gp(20, 'GP15'),
    gp(21, 'GP16'), gp(22, 'GP17'), gp(23, 'GND'), gp(24, 'GP18'), gp(25, 'GP19'),
    gp(26, 'GP20'), gp(27, 'GP21'), gp(28, 'GND'), gp(29, 'GP22'), pin(30, 'RUN', 'control'),
    gp(31, 'GP26'), gp(32, 'GP27'), gp(33, 'GND'), gp(34, 'GP28'), pin(35, 'ADC_VREF', 'adc-ref'),
    pin(36, '3V3(OUT)', 'power'), pin(37, '3V3_EN', 'control'), gp(38, 'GND'), pin(39, 'VSYS', 'power'), pin(40, 'VBUS', 'power'),
  ],
};

const gpio = (number: number, n: number) => pin(number, `GPIO ${n}`, 'gpio');
const ALSO_GPIO = 'also GPIO-capable';

export const STEPFPGA: BoardSpec = {
  product: 'STEPFPGA',
  pins: [
    pin(1, '3.3V', 'power'),
    pin(2, 'I2C SCL', 'i2c', ALSO_GPIO),
    pin(3, 'I2C SDA', 'i2c', ALSO_GPIO),
    ...Array.from({ length: 16 }, (_, i) => gpio(4 + i, i)), // pins 4–19: GPIO 0–15
    pin(20, 'GND', 'gnd'),
    pin(21, 'GND', 'gnd'),
    pin(22, 'SPI SI', 'spi', ALSO_GPIO),
    pin(23, 'SPI SO', 'spi', ALSO_GPIO),
    pin(24, 'SPI SCK', 'spi', ALSO_GPIO),
    pin(25, 'SPI CS', 'spi', ALSO_GPIO),
    ...Array.from({ length: 14 }, (_, i) => gpio(26 + i, 16 + i)), // pins 26–39: GPIO 16–29
    pin(40, 'VBUS', 'power'),
  ],
};

export const BOARD_PIN_COUNT = 40;
export const boardPinId = (number: number) => `pin-${number}`;
export const boardPinSide = (number: number): 'left' | 'right' => (number <= 20 ? 'left' : 'right');

/** Pins in display order: left side top → bottom (1…20), then right side top → bottom (40…21). */
export function boardDisplayOrder(board: BoardSpec): BoardPin[] {
  const by = (n: number) => board.pins.find((p) => p.number === n)!;
  return [...Array.from({ length: 20 }, (_, i) => by(i + 1)), ...Array.from({ length: 20 }, (_, i) => by(40 - i))];
}

/** The IC generator spec of a board's Block Diagram (same pins, numbers and names). */
export function boardIcSpec(board: BoardSpec, id: string, name: string, category: string): IcSpec {
  const pins: IcPinSpec[] = boardDisplayOrder(board).map((p) => ({
    id: boardPinId(p.number),
    number: String(p.number),
    name: p.name,
    side: boardPinSide(p.number),
  }));
  return { id, name, refPrefix: 'U', category, defaultValue: board.product, pins };
}

/** Terminal tooltip text: "Pin 2 · I2C SCL (also GPIO-capable)". */
export function boardPinTitle(p: { number?: string; name?: string; alt?: string }): string {
  return `${p.number ? `Pin ${p.number} · ` : ''}${p.name ?? ''}${p.alt ? ` (${p.alt})` : ''}`;
}
