// Build the Standard Library development boards and display modules from the supplied artwork
// and the shared pin map.
//
//   node scripts/std-boards.mts      (then: npm run library:sync)
//
// Sources (never modified): public/library/symbols/other/
//                             Arduino Uno.svg, ESP32S3.svg, ESP32S3 Xiao.svg, ssd1306.svg, st7789.svg
//                           public/library/symbols/sensors-modules/ (v0.9.4)
//                             SD Card Module.svg, ESP32 WiFi Module.svg (the latter is an ESP-01S)
// Pin map:                  src/library/devboards/pinmaps.ts (one source for both representations)
// Output:                   public/library/symbols/development-boards/<key>-{board,block}.symbol.json
//                           public/library/symbols/display-modules/<key>-{board,block}.symbol.json
//                           public/library/symbols/sensors-modules/<key>-{board,block}.symbol.json
//
// Board View: the artwork as authored (no turn, no distortion), scaled so the header pitch
// (25.4 artwork units = 2.54 mm) is one grid step, and shifted by whole grid steps so the first
// contact sits on a grid point. Every anchor is the exact contact centre: contacts on the same
// header row at the 2.54 mm pitch land on the grid; others (the second row, the Uno's offset
// header) keep their exact off-grid positions, so each dot is drawn on its contact. Dots use the
// EIM terminal colours over the fade-able body; pin names are optional labels (hidden by default).
// No insertion footprint, except for products marked `seat` (v0.9.4): one straight header row at
// the 2.54 mm pitch (checked here), whose contacts become instrument.mountPins.
//
// Block Diagram: the Generic IC generator's symbol for the same contacts (anchors on the grid,
// pin lines moved into the terminals so opacity fades only the body), names and numbers shown.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generateIcSymbol } from '../src/library/custom/icGenerator.ts';
import { CONTACT_COLORS, DEV_PRODUCTS, blockId, boardViewId, type DevProduct } from '../src/library/devboards/pinmaps.ts';

const ROOT = fileURLToPath(new URL('../public/library/symbols/', import.meta.url));

const GRID = 10;
const NAME_SIZE = 7;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
type Pt = { x: number; y: number };

const FOLDER: Record<DevProduct['category'], string> = {
  'Development Boards': 'development-boards',
  'Display Modules': 'display-modules',
  'Sensors & Modules': 'sensors-modules',
};

/** The drawing of a plain SVG file: everything inside <svg>. */
function drawing(file: string, dir = 'other'): { markup: string; w: number; h: number } {
  const text = readFileSync(ROOT + dir + '/' + file, 'utf8').replace(/\r\n/g, '\n');
  const open = /<svg\b[^>]*>/.exec(text);
  const end = text.lastIndexOf('</svg>');
  if (!open || end < 0) throw new Error(`${file}: <svg> element not found`);
  const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(open[0]);
  if (!vb) throw new Error(`${file}: expected viewBox="0 0 w h"`);
  const markup = text
    .slice(open.index + open[0].length, end)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<title>[\s\S]*?<\/title>/, '')
    .replace(/>\s+</g, '><')
    .replace(/\s+/g, ' ')
    .trim();
  return { markup, w: Number(vb[1]), h: Number(vb[2]) };
}

const common = (p: DevProduct) => ({
  category: p.category,
  manufacturer: p.manufacturer,
  product: p.product,
  family: p.category,
  version: '1.0',
  refPrefix: p.category === 'Display Modules' ? 'DS' : 'U',
  hideValue: true,
  showProduct: true,
  defaultValue: p.product,
});

function boardView(p: DevProduct) {
  const art = drawing(p.art, p.artDir);
  const s = GRID / p.pitch;
  const o = p.contacts[0].at;
  // local = s·(src − o) − shift; the shift (whole grid steps) centres the artwork.
  const sx = Math.round((s * (art.w / 2 - o.x)) / GRID) * GRID;
  const sy = Math.round((s * (art.h / 2 - o.y)) / GRID) * GRID;
  const map = (q: Pt): Pt => ({ x: s * (q.x - o.x) - sx, y: s * (q.y - o.y) - sy });
  const exact = (v: number) => {
    const g = Math.round(v / GRID) * GRID;
    return Math.abs(g - v) < 0.01 ? g : r3(v); // only floating-point noise is snapped
  };
  const pins = p.contacts.map((ct) => {
    const q = map(ct.at);
    return { id: ct.id, x: exact(q.x), y: exact(q.y), name: ct.name, ...(ct.number ? { number: ct.number } : {}), ...(ct.alt ? { alt: ct.alt } : {}) };
  });
  if (new Set(pins.map((q) => `${q.x},${q.y}`)).size !== pins.length) throw new Error(`${p.key}: two contacts share an anchor`);
  if (p.seat) {
    // One straight row, left → right, on the grid; consecutive contacts one grid step apart
    // (v0.9.11: or a whole number of steps, for a row with empty positions such as the AD8221).
    const straight = pins.every((q, i) => q.y === pins[0].y && q.x % GRID === 0 && q.y % GRID === 0 && (i === 0 || (q.x - pins[i - 1].x >= GRID && (q.x - pins[i - 1].x) % GRID === 0)));
    if (!straight) throw new Error(`${p.key}: seat needs one straight header row at the 2.54 mm pitch`);
  }
  const k = Math.round(s * 1e6) / 1e6;
  const tx = r3(-s * o.x - sx);
  const ty = r3(-s * o.y - sy);
  const body = `<g fill="#000" stroke="none" stroke-width="1" stroke-linecap="butt" stroke-linejoin="miter"><g transform="matrix(${k} 0 0 ${k} ${tx} ${ty})">${art.markup}</g></g>`;
  const a = map({ x: 0, y: 0 });
  const b = map({ x: art.w, y: art.h });
  const bounds = { x: r3(a.x), y: r3(a.y), w: r3(b.x - a.x), h: r3(b.y - a.y) };
  const terminals = pins
    .map((q, i) => {
      const g = p.contacts[i].group;
      return g === 'nc'
        ? `<circle cx="${q.x}" cy="${q.y}" r="2.6" fill="#ffffff" stroke="#6b7280" stroke-width="1"/>`
        : `<circle cx="${q.x}" cy="${q.y}" r="3" fill="${CONTACT_COLORS[g]}" stroke="#f2f2f2" stroke-width="0.8"/>`;
    })
    .join('');
  // Optional pin names, vertical, just outside the artwork edge next to their header.
  const texts = pins.map((q, i) => {
    // v0.9.10: a header column on the right edge: horizontal names right of the artwork.
    if (p.contacts[i].edge === 'right') return { x: r3(bounds.x + bounds.w + 3), y: r3(q.y + 2.5), text: q.name, size: NAME_SIZE, anchor: 'start', role: 'pin-name' };
    const top = p.contacts[i].edge === 'top';
    return {
      x: q.x,
      y: r3(top ? bounds.y - 3 : bounds.y + bounds.h + 3),
      text: q.name,
      size: NAME_SIZE,
      anchor: top ? 'start' : 'end',
      vertical: true,
      role: 'pin-name',
    };
  });
  const labelRoom = (edge: 'top' | 'bottom') => {
    const n = Math.max(0, ...p.contacts.filter((ct) => ct.edge === edge).map((ct) => ct.name.length));
    return n ? Math.ceil(n * NAME_SIZE * 0.6 + 3) : 0;
  };
  return {
    id: boardViewId(p),
    name: `${p.product} — ${p.category === 'Display Modules' ? 'Module View' : 'Board View'}`,
    description: p.description.board,
    keywords: [...p.keywords, p.category === 'Display Modules' ? 'module view' : 'board view'],
    ...common(p),
    representation: 'illustration',
    kind: 'svg',
    body,
    pins,
    texts,
    bounds,
    // Above the (optional) top-header names, so the reference never covers them.
    refPos: { x: r3(bounds.x + bounds.w / 2), y: r3(bounds.y - 10 - labelRoom('top')) },
    valuePos: { x: r3(bounds.x + bounds.w / 2), y: r3(bounds.y + bounds.h + 10 + labelRoom('bottom')) },
    instrument: {
      type: 'board',
      display: bounds,
      terminals,
      pinLabels: { names: false, numbers: false },
      ...(p.seat ? { mountPins: pins.map((q) => q.id) } : {}),
    },
  };
}

function blockDiagram(p: DevProduct) {
  const by = new Map(p.contacts.map((ct) => [ct.id, ct]));
  const side = (ids: string[], s: 'left' | 'right') =>
    ids.map((id) => {
      const ct = by.get(id);
      if (!ct) throw new Error(`${p.key}: block lists unknown contact ${id}`);
      return { id, number: ct.number, name: ct.name, side: s };
    });
  const listed = [...p.block.left, ...p.block.right];
  if (listed.length !== p.contacts.length || new Set(listed).size !== listed.length) throw new Error(`${p.key}: the block must list every contact once`);
  const name = `${p.product} — Block Diagram`;
  const sym = generateIcSymbol({
    id: blockId(p),
    name,
    refPrefix: common(p).refPrefix,
    category: p.category,
    defaultValue: p.product,
    pins: [...side(p.block.left, 'left'), ...side(p.block.right, 'right')],
    fill: true,
  });
  const lines = sym.body.match(/<line\b[^>]*\/>/g) ?? [];
  if (lines.length !== p.contacts.length) throw new Error(`${p.key}: expected ${p.contacts.length} pin lines, got ${lines.length}`);
  const body = lines.reduce((acc, l) => acc.replace(l, ''), sym.body);
  const bodyRect = { x: sym.bounds.x + 20, y: sym.bounds.y, w: sym.bounds.w - 40, h: sym.bounds.h };
  return {
    ...sym,
    description: p.description.block,
    keywords: [...p.keywords, 'block diagram'],
    ...common(p),
    representation: 'block',
    kind: 'ic',
    body,
    pins: sym.pins.map((q) => {
      const ct = by.get(q.id)!;
      return { ...q, ...(ct.number ? { number: ct.number } : {}), ...(ct.alt ? { alt: ct.alt } : {}) };
    }),
    texts: [...(sym.texts ?? []), ...(p.block.centre ? [{ x: 0, y: 0, text: p.block.centre, size: 9, anchor: 'middle', vertical: true }] : [])],
    instrument: {
      type: 'board',
      display: bodyRect,
      terminals: `<g stroke="currentColor" stroke-width="1.5" stroke-linecap="round">${lines.join('')}</g>`,
      pinLabels: { names: true, numbers: true },
    },
  };
}

const file = (sym: Record<string, unknown>) =>
  JSON.stringify({ format: 'schematic-lite-symbol', schemaVersion: 1, app: 'EIM Schematic Lite', symbol: sym }, null, 2) + '\n';

const written: string[] = [];
for (const p of DEV_PRODUCTS) {
  const dir = ROOT + FOLDER[p.category] + '/';
  mkdirSync(dir, { recursive: true });
  for (const [suffix, sym] of [
    ['board', boardView(p)],
    ['block', blockDiagram(p)],
  ] as const) {
    const name = `${p.key}-${suffix}.symbol.json`;
    writeFileSync(dir + name, file(sym as Record<string, unknown>));
    written.push(`${FOLDER[p.category]}/${name}`);
  }
  const bv = boardView(p);
  const off = bv.pins.filter((q) => q.x % GRID !== 0 || q.y % GRID !== 0).length;
  console.log(`${p.key}: ${bv.pins.length} contacts, ${bv.pins.length - off} on the grid, ${off} at exact off-grid contact positions`);
}
console.log(`Standard boards: wrote ${written.join(', ')}`);
