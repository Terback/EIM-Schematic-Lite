// Build the EIM Library instrument symbols from the original product SVGs.
//
//   node scripts/eim-instruments.mts      (then: npm run library:sync)
//
// Sources (never modified): public/library/eim/instruments/{MEGO,VEGO,Zoolark_FG,Zoolark_Osc}.svg,
//                           public/library/eim/circuit-modules/MEGO Dual.svg
// Output:                   public/library/eim/instruments/{mego,vego,zoolark}.symbol.json,
//                           public/library/eim/circuit-modules/mego-dual.symbol.json
//
// The artwork is copied as authored (Inkscape metadata removed) and placed in symbol-local
// coordinates by one wrapping transform. VEGO and Zoolark share one scale, chosen so VEGO's two
// red terminals are exactly 60 units (6 grid steps) apart; MEGO is drawn 19/12 larger so its
// terminal pairs match a breadboard's power rails; every anchor sits on the 10-unit grid.
// Derived content, all clearly separate from the source artwork:
//  - terminals (drawn at full opacity, apart from the faded illustration): MEGO four dots (red,
//    black, red, black) on the right edge; VEGO its three rings redrawn red, black (GND), red;
//  - Zoolark: four connection dots on the right edge (WAV brown, CH1 yellow, CH2 cyan, GND black), and in the Function Generator screen
//    four background-coloured patches over the numbers printed in the screenshot (1.0, 10.00, 0,
//    kHz) so the app can draw the user's own values (or none) in their place.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('../public/library/eim/instruments/', import.meta.url));
const MODULES = fileURLToPath(new URL('../public/library/eim/circuit-modules/', import.meta.url));
/** Products to build (all when no names are given): mego vego zoolark mego-dual. */
const ONLY = new Set(process.argv.slice(2));
const want = (name: string) => ONLY.size === 0 || ONLY.has(name);
const PX = 0.2645833333; // Inkscape: mm per source unit (96 dpi)
const S = 60 / (247.9 - 195.2); // local units per source unit (VEGO red terminals 60 apart)
const K = S / PX; // local units per mm (the SVG files' user unit)

const r3 = (v: number) => Math.round(v * 1000) / 1000;
type Pt = { x: number; y: number };

/**
 * Map from source units (after the files' own translations) to symbol-local coordinates.
 * `m` enlarges one product relative to the shared scale (1 = shared scale).
 */
function frame(off: Pt, c: Pt, p: Pt, m = 1) {
  const s = S * m;
  const k = K * m;
  // mm = PX * src + off  →  local = s * (src - c) + p = k * mm + t
  const t = { x: -k * off.x - s * c.x + p.x, y: -k * off.y - s * c.y + p.y };
  return {
    src: (q: Pt): Pt => ({ x: r3(s * (q.x - c.x) + p.x), y: r3(s * (q.y - c.y) + p.y) }),
    mm: (q: Pt): Pt => ({ x: r3(k * q.x + t.x), y: r3(k * q.y + t.y) }),
    wrap: (markup: string) => `<g transform="matrix(${Math.round(k * 1e6) / 1e6} 0 0 ${Math.round(k * 1e6) / 1e6} ${r3(t.x)} ${r3(t.y)})">${markup}</g>`,
  };
}

/** The drawing layer of an Inkscape file, without editor metadata or line breaks. */
function layer(file: string, dir = DIR): string {
  const text = readFileSync(dir + file, 'utf8');
  const start = text.indexOf('<g', text.indexOf('</defs>'));
  const end = text.lastIndexOf('</svg>');
  if (start < 0 || end < 0) throw new Error(`${file}: drawing layer not found`);
  return text
    .slice(start, end)
    .replace(/\s(?:inkscape|sodipodi):[\w-]+="[^"]*"/g, '')
    .replace(/\sclass="[^"]*"/g, '')
    .replace(/xlink:href=/g, 'href=')
    .replace(/(data:image\/png;base64,)([^"]*)"/g, (_m, head: string, data: string) => head + data.replace(/&#10;|\s/g, '') + '"')
    .replace(/>\s+</g, '><')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The drawing of a plain SVG file: everything inside <svg>, without <title> and editor metadata,
 * on one line. Place it with `art`, which restores SVG's defaults (black fill, no stroke): symbol
 * bodies are drawn inside fill="none" stroke="currentColor", which the artwork must not inherit.
 */
function plain(file: string, dir = DIR): string {
  const text = readFileSync(dir + file, 'utf8');
  const open = /<svg\b[^>]*>/.exec(text);
  const end = text.lastIndexOf('</svg>');
  if (!open || end < 0) throw new Error(`${file}: <svg> element not found`);
  return text
    .slice(open.index + open[0].length, end)
    .replace(/<title\b[^>]*>[\s\S]*?<\/title>/, '')
    .replace(/<sodipodi:namedview\b[^>]*?(\/>|>[\s\S]*?<\/sodipodi:namedview>)/, '')
    .replace(/<metadata\b[\s\S]*?<\/metadata>/, '')
    .replace(/\s(?:inkscape|sodipodi):[\w-]+="[^"]*"/g, '')
    .replace(/\sxmlns:xlink="[^"]*"/g, '')
    .replace(/xlink:href=/g, 'href=')
    .replace(/>\s+</g, '><')
    .replace(/\s+/g, ' ')
    .trim();
}
const ART = '<g fill="#000" stroke="none" stroke-width="1" stroke-linecap="butt" stroke-linejoin="miter">';
const art = (markup: string) => `${ART}${markup}</g>`;

function image(markup: string): { tag: string; rest: string } {
  const m = /<image\b[^>]*\/>/.exec(markup);
  if (!m) throw new Error('no <image> in Zoolark artwork');
  return { tag: m[0], rest: markup.replace(m[0], '') };
}
const attr = (tag: string, name: string) => Number(new RegExp(`\\s${name}="([^"]+)"`).exec(tag)?.[1]);
const href = (tag: string) => /\shref="([^"]+)"/.exec(tag)![1];

const rect = (a: Pt, b: Pt) => ({ x: r3(Math.min(a.x, b.x)), y: r3(Math.min(a.y, b.y)), w: r3(Math.abs(b.x - a.x)), h: r3(Math.abs(b.y - a.y)) });
/** A ring (outer radius ro, hole ri) as one even-odd path. */
const ring = (p: Pt, ro: number, ri: number, attrs: string) => {
  const c = (r: number) => `M${r3(p.x - r)} ${r3(p.y)}a${r3(r)} ${r3(r)} 0 1 0 ${r3(2 * r)} 0a${r3(r)} ${r3(r)} 0 1 0 ${r3(-2 * r)} 0Z`;
  return `<path d="${c(ro)}${c(ri)}" fill-rule="evenodd" ${attrs}/>`;
};
const dot = (p: Pt, fill: string, edge: string) => `<circle cx="${p.x}" cy="${p.y}" r="3.5" fill="${fill}" stroke="${edge}" stroke-width="0.8"/>`;

function symbolFile(sym: Record<string, unknown>) {
  return JSON.stringify({ format: 'schematic-lite-symbol', schemaVersion: 1, app: 'EIM Schematic Lite', symbol: sym }, null, 2) + '\n';
}

/** EIM terminal colours: power red, GND black (drawn with a light outline), signal green. */
const RED = '#dc2626';
const BLACK = '#111111';
const GREEN = '#16a34a';

const common = {
  category: 'Instruments',
  representation: 'illustration',
  manufacturer: 'EIM Technology',
  family: 'EIM Instruments',
  version: '1.0',
  refPrefix: 'U',
  kind: 'svg',
  hideValue: true,
};

// ── MEGO (DC power supply) ──
if (want('mego')) {
  // MEGO.svg: a plain 800 × 800 drawing (no Inkscape transforms). Body outline (first path):
  // x 70…729.5, y 143…657, stroke 5; its bottom edge is straight from x 111 (y 657) to x 686
  // (y 656.2). No terminals are drawn in the artwork: the four terminals are derived dots on
  // that bottom edge.
  // Scale 0.4 local units per source unit (264 × 206 local, about the old MEGO's size). The
  // source point (399.5, 656.6), the middle of the bottom edge, maps to (−5, 100), so the dots
  // sit on the edge line (within 0.2 units along the drawn slope) and on the grid.
  // Breadboard calibration: two red/black pairs, one pitch within a pair and 18 pitches pair to
  // pair, like a breadboard's power rails (breadboard/geometry.ts RAILS: TN −90, TP −80, BN 90,
  // BP 100). Installed turned 90° counter-clockwise (bottom edge facing the board), local
  // (x, 100) goes to (100, −x): terminal 1 (80) → TP (+, red), terminal 2 (90) → TN (−, black),
  // terminal 3 (−100) → BP (+, red), terminal 4 (−90) → BN (−, black).
  const s = 0.4;
  const map = (q: Pt): Pt => ({ x: r3(s * (q.x - 399.5) - 5), y: r3(s * (q.y - 656.6) + 100) });
  const k = s;
  const t = map({ x: 0, y: 0 });
  const body = art(`<g transform="matrix(${k} 0 0 ${k} ${t.x} ${t.y})">${plain('MEGO.svg')}</g>`);
  // Outline including its stroke (2.5 each side).
  const outline = rect(map({ x: 67.5, y: 140.5 }), map({ x: 732, y: 659.5 }));
  // Dark screen: M186.5 205.5H386.5V331.5H186.5Z (stroke 3), inside the stroke.
  const display = rect(map({ x: 188, y: 207 }), map({ x: 385, y: 330 }));
  const pins = [
    { id: 'terminal-1', x: 80, y: 100, name: 'Terminal 1 (+, red)' },
    { id: 'terminal-2', x: 90, y: 100, name: 'Terminal 2 (GND, black)' },
    { id: 'terminal-3', x: -100, y: 100, name: 'Terminal 3 (+, red)' },
    { id: 'terminal-4', x: -90, y: 100, name: 'Terminal 4 (GND, black)' },
  ];
  const colours = [RED, BLACK, RED, BLACK];
  const terminals = pins.map((p, i) => dot(p, colours[i], '#f2f2f2')).join('');
  // Bounds: the outline, extended to cover the dots on the bottom edge.
  const bounds = { ...outline, h: r3(Math.max(outline.y + outline.h, 100 + 4.3) - outline.y) };
  writeFileSync(
    DIR + 'mego.symbol.json',
    symbolFile({
      id: 'eim-mego',
      name: 'MEGO',
      product: 'MEGO',
      description:
        'EIM MEGO portable DC power supply (product illustration) with two red (+) / black (GND) terminal pairs on its bottom edge. Turned 90° counter-clockwise, the pairs match a breadboard’s two power-rail pairs. The output voltage shown on its display is set per instance and is illustrative only.',
      keywords: ['MEGO', 'EIM', 'power supply', 'DC power supply', 'portable power supply', 'voltage source', 'instrument'],
      ...common,
      defaultValue: 'MEGO',
      body,
      pins,
      bounds,
      refPos: { x: r3(bounds.x + bounds.w / 2), y: r3(bounds.y - 10) },
      valuePos: { x: r3(bounds.x + bounds.w / 2), y: r3(bounds.y + bounds.h + 10) },
      instrument: { type: 'mego', display, terminals },
    }),
  );
}

// ── VEGO (digital multimeter) ──
if (want('vego')) {
  // Source units of group g226; translations sum to (−47.6515, −136.4721) mm.
  const f = frame({ x: -13.31142808 - 34.34003025, y: -6.492026416 - 129.980057 }, { x: 221.55, y: 638.4 }, { x: 0, y: 50 });
  // Whole drawing = viewBox (0…21.960 × 0…40.534 mm).
  const bounds = rect(f.mm({ x: 0, y: 0 }), f.mm({ x: 21.96041768, y: 40.53416485 }));
  // LCD window (path219): x 189.4…253.7, y 530.7…570.8.
  const display = rect(f.src({ x: 189.4, y: 530.7 }), f.src({ x: 253.7, y: 570.8 }));
  // Terminal centres in the artwork: left (195.2, 638.4), right (247.9, 638.4), centre (221.6, 647.5).
  const c = f.src({ x: 221.6, y: 647.5 });
  const pins = [
    { id: 'left-terminal', ...f.src({ x: 195.2, y: 638.4 }), name: 'Left terminal (red)' },
    { id: 'center-terminal', x: Math.round(c.x / 10) * 10, y: Math.round(c.y / 10) * 10, name: 'GND' },
    { id: 'right-terminal', ...f.src({ x: 247.9, y: 638.4 }), name: 'Right terminal (red)' },
  ];
  // The three terminal rings (outer radius 5.8, hole 3.2 source units) are redrawn in fixed
  // colours as the instrument's terminals (never faded): left/right red, centre black (GND) with
  // a light outline so it stays visible on the black case. The original rings leave the body.
  let art = layer('VEGO.svg');
  for (const g of [/<g id="g222"><path [^>]*\/><\/g>/, /<g id="g224"><g id="g223"><path [^>]*\/><\/g><\/g>/, /<g id="g225"><path [^>]*\/><\/g>/]) {
    if ((art.match(new RegExp(g, 'g')) ?? []).length !== 1) throw new Error(`VEGO.svg: terminal ${g} not found`);
    art = art.replace(g, '');
  }
  const ro = r3(5.8 * S);
  const ri = r3(3.2 * S);
  const terminals =
    ring(f.src({ x: 195.2, y: 638.4 }), ro, ri, 'fill="#dc2626"') +
    ring(c, ro, ri, 'fill="#111111" stroke="#9ca3af" stroke-width="0.6"') +
    ring(f.src({ x: 247.9, y: 638.4 }), ro, ri, 'fill="#dc2626"');
  writeFileSync(
    DIR + 'vego.symbol.json',
    symbolFile({
      id: 'eim-vego',
      name: 'VEGO',
      product: 'VEGO',
      description: 'EIM VEGO digital measurement instrument (product illustration). The measurement mode (A, mA, V, Ω) and an optional reading are set per instance and are illustrative only.',
      keywords: ['VEGO', 'EIM', 'multimeter', 'meter', 'voltage', 'current', 'resistance', 'instrument'],
      ...common,
      defaultValue: 'VEGO',
      body: `<g stroke="none">${f.wrap(art)}</g>`,
      pins,
      bounds,
      refPos: { x: 0, y: r3(bounds.y - 10) },
      valuePos: { x: 0, y: r3(bounds.y + bounds.h + 10) },
      instrument: { type: 'vego', display, terminals },
    }),
  );
}

// ── Zoolark (function generator / oscilloscope) ──
if (want('zoolark')) {
  // Both files place the casing (group g218) at the same mm offset (−81.8356, −150.7596).
  const f = frame({ x: -81.835625, y: -150.759583 }, { x: 427.0, y: 620.5 }, { x: 60, y: 0 });
  const bounds = rect(f.mm({ x: 0, y: 0 }), f.mm({ x: 31.19437591, y: 26.82875141 }));
  const fg = image(layer('Zoolark_FG.svg'));
  const osc = image(layer('Zoolark_Osc.svg'));
  // <image> positions are in each file's own frame: FG inside layer1 + g2, Osc inside layer1.
  const screen = (tag: string, dx: number, dy: number) => {
    const a = f.mm({ x: attr(tag, 'x') + dx, y: attr(tag, 'y') + dy });
    const b = f.mm({ x: attr(tag, 'x') + dx + attr(tag, 'width'), y: attr(tag, 'y') + dy + attr(tag, 'height') });
    return rect(a, b);
  };
  const fgRect = screen(fg.tag, -7.675154801 - 0.9655886466, -8.796419835 - 41.71248095);
  const oscRect = screen(osc.tag, -29.46870756, -13.03061814);
  const img = (r: { x: number; y: number; w: number; h: number }, tag: string) =>
    `<image x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" preserveAspectRatio="none" href="${href(tag)}"/>`;

  // Function Generator screenshot: 1120 × 1119 px; measured boxes of the printed numbers.
  const PW = 1120;
  const PH = 1119;
  const px = (x: number, y: number): Pt => ({ x: r3(fgRect.x + (x * fgRect.w) / PW), y: r3(fgRect.y + (y * fgRect.h) / PH) });
  const patch = (x0: number, y0: number, x1: number, y1: number) => {
    const r = rect(px(x0 - 10, y0 - 8), px(x1 + 10, y1 + 8));
    return `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="#262626"/>`;
  };
  const patches = [patch(662, 500, 755, 553), patch(625, 713, 802, 766), patch(697, 927, 732, 980), patch(926, 710, 1037, 765)].join('');
  // Value text: centred where the original numbers were, baseline on their baseline; the
  // digits were 53 px tall (≈ 74 px type). Free width: between the labels and the units.
  const size = r3((74 * fgRect.w) / PW);
  const field = (cx: number, base: number, maxPx: number) => ({ ...px(cx, base), size, maxWidth: r3((maxPx * fgRect.w) / PW) });
  const fields = {
    amplitude: field(711, 553, 300),
    frequency: field(711, 766, 300),
    dcOffset: field(711, 980, 300),
    frequencyUnit: field(981.5, 765, 150),
  };

  const pins = [
    { id: 'wav', x: 60, y: -30, name: 'WAV' },
    { id: 'ch1', x: 60, y: -10, name: 'CH1' },
    { id: 'ch2', x: 60, y: 10, name: 'CH2' },
    { id: 'gnd', x: 60, y: 30, name: 'GND' },
  ];
  // Fixed dot colours, top to bottom: WAV brown, CH1 yellow, CH2 cyan, GND black.
  const colours = ['#8b5a2b', '#f2c94c', '#27c7d9', '#222222'];
  const body = `<g stroke="none">${f.wrap(fg.rest)}</g>`;
  const terminals = pins.map((p, i) => dot(p, colours[i], '#f2f2f2')).join('');
  writeFileSync(
    DIR + 'zoolark.symbol.json',
    symbolFile({
      id: 'eim-zoolark',
      name: 'Zoolark',
      product: 'Zoolark',
      description: 'EIM Zoolark instrument (product illustration) with a Function Generator or Oscilloscope screen, chosen per instance. Display values are illustrative only.',
      keywords: ['Zoolark', 'EIM', 'function generator', 'signal generator', 'oscilloscope', 'instrument'],
      ...common,
      defaultValue: 'Zoolark',
      body,
      pins,
      bounds: { x: bounds.x, y: bounds.y, w: r3(bounds.w + 2), h: bounds.h },
      refPos: { x: r3(bounds.x + bounds.w / 2), y: r3(bounds.y - 10) },
      valuePos: { x: r3(bounds.x + bounds.w / 2), y: r3(bounds.y + bounds.h + 10) },
      instrument: {
        type: 'zoolark',
        display: fgRect,
        layers: {
          'function-generator': `<g stroke="none">${img(fgRect, fg.tag)}${patches}</g>`,
          oscilloscope: `<g stroke="none">${img(oscRect, osc.tag)}</g>`,
        },
        fields,
        terminals,
      },
    }),
  );
}

// ── MEGO Dual (positive / negative DC supply; a circuit module, kept in circuit-modules/) ──
if (want('mego-dual')) {
  // One bitmap covering the whole drawing (0…94.095 × 0…69.177 mm; the layer's translation and
  // the image position cancel out). Measured in mm: bottom terminal holes at y 60.78, x 6.68
  // (Ve, positive), 11.48 (GND), 82.43 (GND), 87.25 (Ve, negative); the blank slate screen
  // panel x 25.5…61.85, y 16.85…37.8 (the artwork shows no numbers, so nothing is covered).
  // Breadboard calibration: the centres of the two terminal pairs (9.08 and 84.84 mm) are 180
  // units apart, the distance between a breadboard's top and bottom power-rail pairs (TN/TP
  // −90/−80, BN/BP 90/100). The anchors are one pitch apart, centred on each pair (within 0.7
  // units of the artwork holes): −100, −90 | 80, 90, row at y = 60. Turned 90° (terminals on the
  // right), blue/black is the top pair and black/red the bottom pair.
  const KD = 180 / ((82.43 + 87.25) / 2 - (6.68 + 11.48) / 2);
  const cx = (6.68 + 11.48) / 2 + 95 / KD;
  const cy = 60.78 - 60 / KD;
  const mm = (q: Pt): Pt => ({ x: r3(KD * (q.x - cx)), y: r3(KD * (q.y - cy)) });
  const k = Math.round(KD * 1e6) / 1e6;
  const body = `<g stroke="none"><g transform="matrix(${k} 0 0 ${k} ${r3(-KD * cx)} ${r3(-KD * cy)})">${layer('MEGO Dual.svg', MODULES)}</g></g>`;
  const bounds = rect(mm({ x: 0, y: 0 }), mm({ x: 94.09500121, y: 69.17725763 }));
  const display = rect(mm({ x: 25.5, y: 16.85 }), mm({ x: 61.85, y: 37.8 }));
  const pins = [
    { id: 'vcc-positive', x: -100, y: 60, name: 'VCC+' },
    { id: 'gnd-left', x: -90, y: 60, name: 'GND (Left)' },
    { id: 'gnd-right', x: 80, y: 60, name: 'GND (Right)' },
    { id: 'vcc-negative', x: 90, y: 60, name: 'VCC-' },
  ];
  // Fixed dot colours, left to right: VCC+ red, GND black, GND black, VCC- blue (light outlines).
  const colours = ['#dc2626', '#111111', '#111111', '#2563eb'];
  const terminals = pins.map((p, i) => dot(p, colours[i], '#f2f2f2')).join('');
  writeFileSync(
    MODULES + 'mego-dual.symbol.json',
    symbolFile({
      id: 'eim-mego-dual',
      name: 'MEGO Dual',
      product: 'MEGO Dual',
      description:
        'EIM MEGO Dual power supply with a positive and a negative output (product illustration). The two voltages shown on its display are set per instance and are illustrative only. The two GND terminals are separate connection points.',
      keywords: ['MEGO Dual', 'MEGO', 'EIM', 'Dual Power Supply', 'Bipolar Power Supply', 'Positive Negative Supply', 'DC Power Supply', 'power supply', 'instrument'],
      ...common,
      category: 'Circuit Modules',
      defaultValue: 'MEGO Dual',
      body,
      pins,
      bounds,
      refPos: { x: r3(bounds.x + bounds.w / 2), y: r3(bounds.y - 10) },
      valuePos: { x: r3(bounds.x + bounds.w / 2), y: r3(bounds.y + bounds.h + 10) },
      instrument: { type: 'mego-dual', display, terminals },
    }),
  );
}

console.log(`EIM instruments: wrote ${ONLY.size ? [...ONLY].join(', ') : 'all'}`);
