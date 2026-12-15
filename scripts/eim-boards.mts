// Build the EIM development board symbols from the original board SVGs and the shared pin map.
//
//   node scripts/eim-boards.mts      (then: npm run library:sync)
//
// Sources (never modified): public/library/eim/development-boards/{stepico,fpga_2}.svg
// Pin mapping:              src/library/eim/boards.ts (one source for both representations)
// Output:                   public/library/eim/development-boards/
//                             stepico-board.symbol.json, stepico-block.symbol.json,
//                             stepfpga-board.symbol.json, stepfpga-block.symbol.json
//
// Board View: the traced artwork, turned 90° clockwise (USB at the top) by one uniform
// transform, so its two header rows become the left and right sides. The scale makes the
// header pitch exactly 10 units (one grid step), so every pin's y is on the grid; the two
// columns sit where the holes are (x ≈ ±31 / ±29.3: the row spacing is not a whole number of
// pitches, and the artwork is never distorted to force it). Derived content, separate from the
// artwork: coloured hole indicators (drawn at full opacity) and the pin labels (body texts).
// STEPico's three gold pads at the USB-far end are removed and the board colour patched in.
//
// Block Diagram: the Generic IC generator's symbol for the same pins (pin lines moved into the
// instrument terminals so opacity fades only the body).

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generateIcSymbol } from '../src/library/custom/icGenerator.ts';
import {
  BOARD_PIN_COLORS,
  STEPFPGA,
  STEPICO,
  boardDisplayOrder,
  boardIcSpec,
  boardPinId,
  boardPinSide,
  type BoardSpec,
} from '../src/library/eim/boards.ts';

const DIR = fileURLToPath(new URL('../public/library/eim/development-boards/', import.meta.url));
const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
type Pt = { x: number; y: number };

const CATEGORY = 'Development Boards';
const NAME_SIZE = 7;
const NUM_SIZE = 6;
const CHAR_W = 0.6; // average glyph width in em (same estimate as the IC generator)

/** The <path> elements of a VTracer SVG, in drawing order. */
function paths(file: string): string[] {
  const text = readFileSync(DIR + file, 'utf8');
  const out = text.match(/<path\b[^>]*\/>/g);
  if (!out) throw new Error(`${file}: no paths`);
  return out;
}

interface Measured {
  file: string;
  /** Hole centres (source units): x of the first hole, pitch, y of the two header rows. */
  x0: number;
  pitch: number;
  rowTop: number;
  rowBottom: number;
  /** Extent of the whole artwork (source units). */
  art: { x0: number; y0: number; x1: number; y1: number };
  /** Extent of the PCB (pin labels go just outside it). */
  pcb: { y0: number; y1: number };
  /** Optional artwork edit (e.g. removing the gold pads). */
  edit?: (p: string[]) => string[];
}

/**
 * Board View symbol. Source → local: turn 90° clockwise, scale s = 10 / pitch,
 *   x' = −s·(y − cy),  y' = s·(x − cx)
 * with cx at hole 11 (so hole i sits at y' = (i − 10)·10) and cy midway between the rows.
 */
function boardView(board: BoardSpec, m: Measured, id: string, description: string, keywords: string[]) {
  const s = 10 / m.pitch;
  const cx = m.x0 + 10 * m.pitch;
  const cy = (m.rowTop + m.rowBottom) / 2;
  const at = (q: Pt): Pt => ({ x: r3(-s * (q.y - cy)), y: r3(s * (q.x - cx)) });
  const col = r2(s * ((m.rowBottom - m.rowTop) / 2)); // |x| of both pin columns

  let art = paths(m.file);
  if (m.edit) art = m.edit(art);
  const sv = Math.round(s * 1e6) / 1e6;
  const matrix = `matrix(0 ${sv} ${-sv} 0 ${r3(s * cy)} ${r3(-s * cx)})`;
  const body = `<g stroke="none"><g transform="${matrix}">${art.join('')}</g></g>`;

  // Artwork extent after the turn (x from the source y range, y from the source x range).
  const a = at({ x: m.art.x0, y: m.art.y1 });
  const b = at({ x: m.art.x1, y: m.art.y0 });
  const bounds = { x: a.x, y: a.y, w: r3(b.x - a.x), h: r3(b.y - a.y) };
  const pcbLeft = at({ x: 0, y: m.pcb.y1 }).x;
  const pcbRight = at({ x: 0, y: m.pcb.y0 }).x;

  const pins = boardDisplayOrder(board).map((p, i) => {
    const left = boardPinSide(p.number) === 'left';
    const y = ((i % 20) - 10) * 10;
    return {
      id: boardPinId(p.number),
      x: left ? -col : col,
      y,
      name: p.name,
      number: String(p.number),
      ...(p.alt ? { alt: p.alt } : {}),
    };
  });

  // Indicators: a coloured dot over each hole; GND (black) and every dot get a light outline.
  const terminals = pins
    .map((p) => {
      const g = board.pins.find((q) => boardPinId(q.number) === p.id)!.group;
      return `<circle cx="${p.x}" cy="${p.y}" r="2.6" fill="${BOARD_PIN_COLORS[g]}" stroke="#f2f2f2" stroke-width="0.6"/>`;
    })
    .join('');

  // Pin labels just outside the PCB, on the hole's row: the number next to the board, the name
  // beyond it (or next to the board when numbers are hidden).
  const gap = 3;
  const numW = 2 * NUM_SIZE * CHAR_W;
  const texts = pins.flatMap((p) => {
    const left = p.x < 0;
    const edge = left ? pcbLeft - gap : pcbRight + gap;
    const anchor = left ? 'end' : 'start';
    const dir = left ? -1 : 1;
    return [
      { x: r2(edge), y: p.y, text: p.number, size: NUM_SIZE, anchor, role: 'pin-number' },
      {
        x: r2(edge + dir * (numW + gap)),
        y: p.y,
        text: p.name,
        size: NAME_SIZE,
        anchor,
        role: 'pin-name',
        solo: { x: r2(edge), y: p.y },
      },
    ];
  });

  return {
    id,
    name: `${board.product} — Board View`,
    product: board.product,
    description,
    keywords,
    ...common,
    representation: 'illustration',
    kind: 'svg',
    defaultValue: board.product,
    body,
    pins,
    texts,
    bounds,
    refPos: { x: 0, y: r3(bounds.y - 10) },
    valuePos: { x: 0, y: r3(bounds.y + bounds.h + 10) },
    instrument: { type: 'board', display: bounds, terminals, pinLabels: { names: false, numbers: false } },
  };
}

/** Block Diagram: the IC generator's symbol for the same pin map. */
function blockDiagram(board: BoardSpec, id: string, description: string, keywords: string[], centre?: string) {
  const name = `${board.product} — Block Diagram`;
  const sym = generateIcSymbol({ ...boardIcSpec(board, id, name, CATEGORY), fill: true });
  // The generator draws the body rectangle first, then one <line> per pin. The pin lines become
  // the terminals (never faded); the rectangle stays the body.
  const lines = sym.body.match(/<line\b[^>]*\/>/g) ?? [];
  if (lines.length !== 40) throw new Error(`${id}: expected 40 pin lines, got ${lines.length}`);
  const body = lines.reduce((acc, l) => acc.replace(l, ''), sym.body);
  const pinById = new Map(board.pins.map((p) => [boardPinId(p.number), p]));
  const bodyRect = { x: sym.bounds.x + 20, y: sym.bounds.y, w: sym.bounds.w - 40, h: sym.bounds.h };
  return {
    ...sym,
    description,
    keywords,
    ...common,
    representation: 'block',
    kind: 'ic',
    product: board.product,
    body,
    pins: sym.pins.map((p) => {
      const b = pinById.get(p.id)!;
      return { ...p, number: String(b.number), ...(b.alt ? { alt: b.alt } : {}) };
    }),
    texts: [...(sym.texts ?? []), ...(centre ? [{ x: 0, y: 0, text: centre, size: 9, anchor: 'middle', vertical: true }] : [])],
    instrument: {
      type: 'board',
      display: bodyRect,
      terminals: `<g stroke="currentColor" stroke-width="1.5" stroke-linecap="round">${lines.join('')}</g>`,
      pinLabels: { names: true, numbers: true },
    },
  };
}

const common = {
  category: CATEGORY,
  manufacturer: 'EIM Technology',
  family: 'EIM Development Boards',
  version: '1.0',
  refPrefix: 'U',
  hideValue: true,
  showProduct: true,
};

function symbolFile(sym: Record<string, unknown>) {
  return JSON.stringify({ format: 'schematic-lite-symbol', schemaVersion: 1, app: 'EIM Schematic Lite', symbol: sym }, null, 2) + '\n';
}

// ── STEPico ──
// Hole centres measured from the traced rings: 20 per row, x = 146.6 + 83.35·i; rows at
// y ≈ 291.4 (top) and 807.5 (bottom). Artwork: x 71.9–1769 (USB from 71.9), y 245–860.1.
// The three gold pads (paths 21–23 with their dark shading 179–181, x 1697–1769,
// y 422–675) are removed; the PCB's openings under them are covered in the board colour.
const PAD_PATHS: [number, string][] = [
  [21, '#AA9266'],
  [22, '#B19A70'],
  [23, '#A38A5C'],
  [179, '#262521'],
  [180, '#252420'],
  [181, '#232321'],
];
const stepico: Measured = {
  file: 'stepico.svg',
  x0: 146.6,
  pitch: 83.35,
  rowTop: 291.4,
  rowBottom: 807.5,
  art: { x0: 71.87, y0: 245, x1: 1769, y1: 860.13 },
  pcb: { y0: 245, y1: 860 },
  edit: (p) => {
    for (const [i, fill] of PAD_PATHS) if (!p[i].includes(`fill="${fill}"`)) throw new Error(`stepico.svg: path ${i} is not the expected gold pad`);
    const drop = new Set(PAD_PATHS.map(([i]) => i));
    const out = p.filter((_, i) => !drop.has(i));
    // Right after the PCB outline (path 0): board green over the pad openings.
    out.splice(1, 0, '<rect x="1695" y="419" width="74" height="259" fill="#386B54"/>');
    return out;
  },
};

// ── STEPFPGA ──
// Hole centres: x = 140 + 70·i; rows at y ≈ 89.3 (top) and 500.0 (bottom).
// Artwork: x 58.9–1543.1 (USB from 58.9), y 48.9–543.3; PCB y 49–540.
const stepfpga: Measured = {
  file: 'fpga_2.svg',
  x0: 140,
  pitch: 69.98,
  rowTop: 89.3,
  rowBottom: 500.0,
  art: { x0: 58.86, y0: 48.87, x1: 1543.12, y1: 543.26 },
  pcb: { y0: 49, y1: 540 },
};

const out: [string, Record<string, unknown>][] = [
  [
    'stepico-board.symbol.json',
    boardView(
      STEPICO,
      stepico,
      'eim-stepico-board',
      'EIM STEPico development board (board illustration, USB at the top) with all 40 header pins as connection points: pins 1–20 on the left, 40–21 on the right. Pin names and numbers can be shown per instance.',
      ['STEPico', 'EIM', 'development board', 'microcontroller', 'RP2040', 'board view', 'pinout', '40-pin'],
    ),
  ],
  [
    'stepico-block.symbol.json',
    blockDiagram(
      STEPICO,
      'eim-stepico-block',
      'EIM STEPico development board as a block diagram (RP2040): the same 40 pins, numbers and names as the Board View.',
      ['STEPico', 'EIM', 'development board', 'microcontroller', 'RP2040', 'block diagram', 'pinout', '40-pin'],
      'RP2040',
    ),
  ],
  [
    'stepfpga-board.symbol.json',
    boardView(
      STEPFPGA,
      stepfpga,
      'eim-stepfpga-board',
      'EIM STEPFPGA development board (board illustration, USB at the top) with all 40 header pins as connection points: pins 1–20 on the left, 40–21 on the right. I2C and SPI pins are also GPIO-capable. Pin names and numbers can be shown per instance.',
      ['STEPFPGA', 'EIM', 'FPGA', 'development board', 'board view', 'pinout', '40-pin'],
    ),
  ],
  [
    'stepfpga-block.symbol.json',
    blockDiagram(
      STEPFPGA,
      'eim-stepfpga-block',
      'EIM STEPFPGA development board as a block diagram: the same 40 pins, numbers and names as the Board View. I2C and SPI pins are also GPIO-capable.',
      ['STEPFPGA', 'EIM', 'FPGA', 'development board', 'block diagram', 'pinout', '40-pin'],
    ),
  ],
];
for (const [file, sym] of out) writeFileSync(DIR + file, symbolFile(sym));
console.log(`EIM boards: wrote ${out.map(([f]) => f).join(', ')}`);
