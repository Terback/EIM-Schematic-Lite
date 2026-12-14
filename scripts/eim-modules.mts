// Build the EIM circuit module symbols from the original module SVGs.
//
//   node scripts/eim-modules.mts      (then: npm run library:sync)
//
// Sources (never modified): public/library/eim/circuit-modules/
//                             10bit-R2R-DAC.svg, Rotary-Encoder.svg, Speaker-Module.svg
// Output:                   public/library/eim/circuit-modules/
//                             r2r-dac.symbol.json, rotary-encoder.symbol.json, speaker-module.symbol.json
// (MEGO Dual, also a circuit module, is built by scripts/eim-instruments.mts.)
//
// The artwork is copied as authored and placed in symbol-local coordinates by one uniform
// transform. Contact centres are read from the SVG geometry (listed below with their source
// elements). The scale makes the module's main contact row exactly one or two grid steps per
// contact pitch, so that row lies on the grid. A contact whose position is within SNAP units of a
// grid point is anchored on that grid point; any other contact (a second connector with a
// different pitch) keeps its exact position, like the header columns of the development boards.
// The artwork is never distorted to force a fit. Each anchor gets one coloured dot (the EIM
// terminal colours: power red, GND black with a light outline, signal green, analog output
// yellow), drawn at full opacity over the faded-able body. Mounting holes, test pads and parts on
// the board are not anchors.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('../public/library/eim/circuit-modules/', import.meta.url));
const GRID = 10;
const SNAP = 0.5;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
type Pt = { x: number; y: number };

/** EIM terminal colours (shared with the instruments). */
export const TERMINAL = {
  power: '#dc2626',
  gnd: '#111111',
  signal: '#16a34a',
  analog: '#f2c94c',
} as const;

const dot = (p: Pt, fill: string) => `<circle cx="${p.x}" cy="${p.y}" r="3.5" fill="${fill}" stroke="#f2f2f2" stroke-width="0.8"/>`;

/** The drawing of a plain SVG file: everything inside <svg>, without the <title>. */
function drawing(file: string): { markup: string; w: number; h: number } {
  const text = readFileSync(DIR + file, 'utf8').replace(/\r\n/g, '\n');
  const open = /<svg\b[^>]*>/.exec(text);
  const end = text.lastIndexOf('</svg>');
  if (!open || end < 0) throw new Error(`${file}: <svg> element not found`);
  const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(open[0]);
  if (!vb) throw new Error(`${file}: expected viewBox="0 0 w h"`);
  const markup = text
    .slice(open.index + open[0].length, end)
    .replace(/<title>[\s\S]*?<\/title>/, '')
    .replace(/>\s+</g, '><')
    .replace(/\s+/g, ' ')
    .trim();
  return { markup, w: Number(vb[1]), h: Number(vb[2]) };
}

interface Contact {
  id: string;
  name: string;
  /** Contact centre in source units (from the SVG geometry). */
  at: Pt;
  colour: string;
}

interface ModuleSpec {
  id: string;
  file: string;
  out: string;
  name: string;
  description: string;
  keywords: string[];
  /** Local units per source unit. */
  scale: number;
  /** A source point that maps onto a grid point (on the main contact row). */
  origin: Pt;
  contacts: Contact[];
  /**
   * Insertion footprint: the contacts that go into breadboard holes (a row drawn at the 2.54 mm
   * pitch). Each must land exactly on a grid point; the build fails otherwise.
   */
  mount: string[];
}

function build(m: ModuleSpec) {
  const art = drawing(m.file);
  const s = m.scale;
  // local = s * (src - origin) + shift; the shift (whole grid steps) centres the module.
  const cx = Math.round((s * (art.w / 2 - m.origin.x)) / GRID) * GRID;
  const cy = Math.round((s * (art.h / 2 - m.origin.y)) / GRID) * GRID;
  const map = (q: Pt): Pt => ({ x: s * (q.x - m.origin.x) - cx, y: s * (q.y - m.origin.y) - cy });
  const snap = (v: number) => {
    const g = Math.round(v / GRID) * GRID;
    return Math.abs(g - v) <= SNAP ? g : r3(v);
  };
  const pins = m.contacts.map((c) => {
    const p = map(c.at);
    return { id: c.id, x: snap(p.x), y: snap(p.y), name: c.name, residual: Math.hypot(snap(p.x) - p.x, snap(p.y) - p.y) };
  });
  const keys = new Set(pins.map((p) => `${p.x},${p.y}`));
  if (keys.size !== pins.length) throw new Error(`${m.id}: two contacts share an anchor`);
  const tx = r3(-s * m.origin.x - cx);
  const ty = r3(-s * m.origin.y - cy);
  const k = Math.round(s * 1e6) / 1e6;
  // SVG defaults restored (black fill, no stroke): bodies are drawn inside fill="none" stroke="currentColor".
  const body = `<g fill="#000" stroke="none" stroke-width="1" stroke-linecap="butt" stroke-linejoin="miter"><g transform="matrix(${k} 0 0 ${k} ${tx} ${ty})">${art.markup}</g></g>`;
  const a = map({ x: 0, y: 0 });
  const b = map({ x: art.w, y: art.h });
  const bounds = { x: r3(a.x), y: r3(a.y), w: r3(b.x - a.x), h: r3(b.y - a.y) };
  const terminals = pins.map((p, i) => dot(p, m.contacts[i].colour)).join('');
  for (const id of m.mount) {
    const p = pins.find((q) => q.id === id);
    if (!p || p.x % GRID !== 0 || p.y % GRID !== 0) throw new Error(`${m.id}: footprint contact ${id} is not on the 2.54 mm lattice`);
  }
  const file = {
    format: 'schematic-lite-symbol',
    schemaVersion: 1,
    app: 'EIM Schematic Lite',
    symbol: {
      id: m.id,
      name: m.name,
      product: m.name,
      description: m.description,
      keywords: m.keywords,
      category: 'Circuit Modules',
      representation: 'illustration',
      manufacturer: 'EIM Technology',
      family: 'EIM Circuit Modules',
      version: '1.0',
      refPrefix: 'U',
      kind: 'svg',
      hideValue: true,
      defaultValue: m.name,
      body,
      pins: pins.map(({ residual: _r, ...p }) => p),
      bounds,
      refPos: { x: r3(bounds.x + bounds.w / 2), y: r3(bounds.y - 10) },
      valuePos: { x: r3(bounds.x + bounds.w / 2), y: r3(bounds.y + bounds.h + 10) },
      instrument: { type: 'module', display: bounds, terminals, mountPins: m.mount },
    },
  };
  writeFileSync(DIR + m.out, JSON.stringify(file, null, 2) + '\n');
  const worst = Math.max(...pins.map((p) => p.residual));
  console.log(`${m.id}: ${pins.length} anchors, ${pins.filter((p) => p.x % GRID === 0 && p.y % GRID === 0).length} on the grid, largest snap ${r3(worst)}`);
}

const pitch = (x0: number, step: number, n: number) => Array.from({ length: n }, (_, i) => x0 + step * i);

// ── 10-bit R2R DAC ──
// Bottom row: eleven sockets, <circle cx="195 + 165·k" cy="708" r="52.5">, silkscreen 9 … 0, GND.
// Upper-right connector: three pads, <g transform="translate(1545|1692|1839 213)"> (pad squares
// centred on the origin), silkscreen GND, GND, Aout. Scale: one grid step (2.54 mm) per socket
// pitch, so the eleven bottom contacts sit in eleven adjacent breadboard holes. The connector's
// pads are 147 source units apart (8.9 units), not a whole pitch: they keep their exact positions.
build({
  id: 'eim-r2r-dac',
  file: '10bit-R2R-DAC.svg',
  out: 'r2r-dac.symbol.json',
  name: '10-bit R2R DAC',
  description:
    'EIM 10-bit R2R resistor network DAC module (product illustration): ten digital inputs D9–D0 and GND along the bottom, and GND, GND and the analog output AOUT on the upper-right connector. Each GND contact is a separate connection point.',
  keywords: ['R2R', 'R-2R', 'DAC', 'digital to analog', 'resistor network', 'ladder', 'EIM', 'circuit module', 'module'],
  scale: 10 / 165,
  origin: { x: 195, y: 708 },
  contacts: [
    ...pitch(195, 165, 10).map((x, i) => ({ id: `d${9 - i}`, name: `D${9 - i}`, at: { x, y: 708 }, colour: TERMINAL.signal })),
    { id: 'gnd', name: 'GND', at: { x: 1845, y: 708 }, colour: TERMINAL.gnd },
    { id: 'gnd-header-1', name: 'GND (connector 1)', at: { x: 1545, y: 213 }, colour: TERMINAL.gnd },
    { id: 'gnd-header-2', name: 'GND (connector 2)', at: { x: 1692, y: 213 }, colour: TERMINAL.gnd },
    { id: 'aout', name: 'AOUT', at: { x: 1839, y: 213 }, colour: TERMINAL.analog },
  ],
  // The eleven bottom sockets seat; the off-pitch upper connector stays free.
  mount: ['d9', 'd8', 'd7', 'd6', 'd5', 'd4', 'd3', 'd2', 'd1', 'd0', 'gnd'],
});

// ── Rotary Encoder & Pushbuttons ──
// Bottom row: five sockets, <circle cx="126 + 102·k" cy="684" r="34.5">, silkscreen A, B, S1, K1, K2.
// Power connector: <g transform="translate(210 316) scale(1.265) translate(-183 -330)"> with two
// pads centred at (144, 360) and (222, 360) → (160.6725, 353.95) and (259.3425, 353.95),
// silkscreen 3V3, GND. Scale: one grid step per socket pitch.
{
  const pad = (x: number): Pt => ({ x: 210 + 1.265 * (x - 183), y: 316 + 1.265 * (360 - 330) });
  build({
    id: 'eim-rotary-encoder',
    file: 'Rotary-Encoder.svg',
    out: 'rotary-encoder.symbol.json',
    name: 'Rotary Encoder & Pushbuttons',
    description:
      'EIM rotary encoder and pushbuttons module (product illustration): 3V3 and GND on the power connector, encoder outputs A and B, encoder switch S1 and pushbuttons K1 and K2 along the bottom.',
    keywords: ['rotary encoder', 'encoder', 'pushbutton', 'push button', 'button', 'knob', 'EIM', 'circuit module', 'module'],
    scale: 10 / 102,
    origin: { x: 126, y: 684 },
    contacts: [
      { id: '3v3', name: '3V3', at: pad(144), colour: TERMINAL.power },
      { id: 'gnd', name: 'GND', at: pad(222), colour: TERMINAL.gnd },
      ...['A', 'B', 'S1', 'K1', 'K2'].map((n, i) => ({ id: n.toLowerCase(), name: n, at: { x: 126 + 102 * i, y: 684 }, colour: TERMINAL.signal })),
    ],
    // The five bottom sockets seat; the power connector (another pitch) stays free.
    mount: ['a', 'b', 's1', 'k1', 'k2'],
  });
}

// ── Speaker Module ──
// Bottom header: four pins, <rect x="89|104|121|137" y="326.5" width="4" height="23.5"> (centres
// x 91, 106, 123, 139), silkscreen GND, GND, VCC, Ain. Anchored near the pin ends (y 344). The
// test pads Ain_Pot, Ain_AC and Out_Put are not connection points. Scale: one grid step per
// header pitch (16 source units, the average drawn pitch); the row is centred on the grid (the
// drawn pins are 15, 17 and 16 apart, so each anchor is within 0.32 units of its pin centre).
build({
  id: 'eim-speaker-module',
  file: 'Speaker-Module.svg',
  out: 'speaker-module.symbol.json',
  name: 'Speaker Module',
  description:
    'EIM speaker module (product illustration) with a four-pin header: GND, GND, VCC and the audio input AIN. Each GND pin is a separate connection point.',
  keywords: ['speaker', 'loudspeaker', 'audio', 'amplifier', 'sound', 'EIM', 'circuit module', 'module'],
  scale: 10 / 16,
  origin: { x: 90.5, y: 344 },
  contacts: [
    { id: 'gnd-1', name: 'GND (1)', at: { x: 91, y: 344 }, colour: TERMINAL.gnd },
    { id: 'gnd-2', name: 'GND (2)', at: { x: 106, y: 344 }, colour: TERMINAL.gnd },
    { id: 'vcc', name: 'VCC', at: { x: 123, y: 344 }, colour: TERMINAL.power },
    { id: 'ain', name: 'AIN', at: { x: 139, y: 344 }, colour: TERMINAL.signal },
  ],
  // The whole four-pin header seats (drawn within 0.32 units of the 2.54 mm pitch).
  mount: ['gnd-1', 'gnd-2', 'vcc', 'ain'],
});
