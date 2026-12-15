// Build the EIM Library instrument symbols from the original product SVGs.
//
//   node scripts/eim-instruments.mts [mego] [vego] [zoolark] [mego-dual]   (then: npm run library:sync)
//
// Sources (never modified): public/library/eim/instruments/
//                             MEGO.svg, VEGO.svg, Zoolark.svg (enclosure),
//                             Zoolark_FG.svg, Zoolark_Osc.svg (only their screen images are used)
//                           public/library/eim/circuit-modules/MEGO Dual.svg
// Output:                   public/library/eim/instruments/{mego,vego,zoolark}.symbol.json,
//                           public/library/eim/circuit-modules/mego-dual.symbol.json
//
// The artwork is copied as authored (editor metadata removed) and placed in symbol-local
// coordinates by one uniform transform per product; every anchor sits on the 10-unit grid.
// Derived content, all clearly separate from the source artwork (see each product below):
//  - terminals, drawn at full opacity over the fade-able illustration, in the EIM terminal
//    colours (power red, GND black with a light outline, signal green, WAV brown, CH1 yellow,
//    CH2 cyan; MEGO Dual's negative output blue): MEGO four dots on its bottom edge, VEGO its
//    three sockets redrawn, Zoolark twelve dots on its header pads, MEGO Dual four dots;
//  - mode layers: VEGO's selector pointer per measurement mode, Zoolark's two screens (with
//    background-coloured patches over the numbers printed in the Function Generator screenshot,
//    so the app can draw the user's own values, or none, in their place).

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('../public/library/eim/instruments/', import.meta.url));
const MODULES = fileURLToPath(new URL('../public/library/eim/circuit-modules/', import.meta.url));
/** Products to build (all when no names are given): mego vego zoolark mego-dual. */
const ONLY = new Set(process.argv.slice(2));
const want = (name: string) => ONLY.size === 0 || ONLY.has(name);
const r3 = (v: number) => Math.round(v * 1000) / 1000;
type Pt = { x: number; y: number };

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
  // (x, 100) goes to (100, −x), so the terminals read 1, 2, 3, 4 = red, black, red, black from top
  // to bottom: terminal 1 (+, x 90) → TN, terminal 2 (GND, 80) → TP, terminal 3 (+, −90) → BN,
  // terminal 4 (GND, −100) → BP. (The order is the product's; the board's rail markings are not
  // taken into account.)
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
    { id: 'terminal-1', x: 90, y: 100, name: 'Terminal 1 (+, red)' },
    { id: 'terminal-2', x: 80, y: 100, name: 'Terminal 2 (GND, black)' },
    { id: 'terminal-3', x: -90, y: 100, name: 'Terminal 3 (+, red)' },
    { id: 'terminal-4', x: -100, y: 100, name: 'Terminal 4 (GND, black)' },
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
        'EIM MEGO portable DC power supply (product illustration) with two red (+) / black (GND) terminal pairs on its bottom edge. Turned 90° counter-clockwise, the terminals read red, black, red, black from top to bottom and the pairs match a breadboard’s two power-rail pairs. The output voltage shown on its display is set per instance and is illustrative only.',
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
  // VEGO.svg: a plain 1920 × 1080 drawing; the meter spans x 768…1156.6, y 139…939.3.
  // Terminals (five concentric circles each, outer r 37.4): left red (851.7, 779) "10A",
  // COM (960.2, 826.7), right red (1073, 779) "VΩHz mA". Scale: the two red terminals exactly 60
  // units apart, as before, so the anchors keep their positions and ids: left (−30, 50),
  // COM (0, 60), right (30, 50). The COM socket is 2.15 source units left of the midline and
  // 47.7 below the red ones, so no uniform scale puts all three on the grid; it is redrawn on its
  // anchor, 2.9 units (10.8 source units) above its place in the artwork, inside the gap the
  // printed bracket leaves for it. All three terminals are redrawn (red, black with a light
  // outline, red) and drawn at full opacity; their original circles leave the body.
  const s = 60 / (1073 - 851.7);
  const map = (q: Pt): Pt => ({ x: r3(s * (q.x - (851.7 + 1073) / 2)), y: r3(s * (q.y - 779) + 50) });
  const t = map({ x: 0, y: 0 });
  const k = Math.round(s * 1e6) / 1e6;
  const wrap = (markup: string) => `<g transform="matrix(${k} 0 0 ${k} ${t.x} ${t.y})">${markup}</g>`;
  const take = (art: string, re: RegExp, what: string): [string, string] => {
    const all = art.match(new RegExp(re.source, 'g')) ?? [];
    if (all.length !== 1) throw new Error(`VEGO.svg: expected one ${what}, found ${all.length}`);
    return [art.replace(re, ''), all[0]];
  };
  let drawing = plain('VEGO.svg');
  for (const [x, y] of [[851.7, 779], [1073, 779], [960.2, 826.7]]) {
    for (const r of ['37.4', '30.4', '18.8', '13.6', '11.8']) [drawing] = take(drawing, new RegExp(`<circle cx="${x}" cy="${y}" r="${r}" fill="#[0-9a-f]{6}"/>`), `terminal circle ${x},${y} r ${r}`);
  }
  // The selector pointer (bar) and its shadow move into one layer per measurement mode.
  let bar: string;
  let shadow: string;
  [drawing, shadow] = take(drawing, /<path fill="#201d1b" opacity="\.6" d="M871 586L880 570L1057 642L1040 678Z"\/>/, 'pointer shadow');
  [drawing, bar] = take(drawing, /<path fill="url\(#bar\)" transform="rotate\(24 962 615\)" d="M867 604L1059 596V635L867 624Z"\/>/, 'pointer bar');
  const gradient = take(drawing, /<linearGradient id="bar"[^>]*>.*?<\/linearGradient>/, 'bar gradient')[1];
  // Screen texts: "AUTO" stays; the unit ("V") is drawn by the app in the chosen mode; "DC" is
  // shown in the DC modes (V, mA, A) only.
  let dc: string;
  [drawing] = take(drawing, /<g aria-label="V" fill="#544f4d"[^>]*>.*?<\/g>/, 'screen unit V');
  [drawing, dc] = take(drawing, /<g aria-label="DC" fill="#544f4d"[^>]*>.*?<\/g>/, 'screen DC');
  // Pointer angles (v0.9.4 calibration). The dial's ticks are every 30° (−5°, 25°, … clockwise
  // from up), but its printed markings are closer together (about 27° apart), so pointing at the
  // ticks drifted away from the labels towards A and mA. The pointer now aims at the centre of
  // each printed marking, measured from the glyph boxes in VEGO.svg about the knob centre
  // (962, 615), clockwise from up: V 291°, Ω 345°, °C/°F 19°, A 71°, mA 94°. The mode
  // references VEGO_volts / _Ohm / _Temp / _Amp / _mA.svg agree within 5° (297°, 348°, 13°, 66°,
  // 90°). The narrow end points west before rotation, so it turns by (marking − 270°); V keeps
  // the artwork's own 24° (294°, 3° from its label's centre). The shadow
  // turns with it, keeping its offset (−1, 4.5) from the bar (the light stays where it was).
  // The bar is nearly symmetric (20 vs 39 tall at its ends), so modes 180° apart would look
  // alike: a light index line along its narrow end marks the tip, as on the real knob.
  const modes: [string, number, boolean][] = [
    ['v', 24, true],
    ['ohm', 75, false],
    ['temp', 109, false],
    ['a', 161, true],
    ['ma', 184, true],
  ];
  const layers: Record<string, string> = {};
  for (const [key, angle, isDc] of modes) {
    const turn = angle - 24;
    const sh = turn ? `<g transform="translate(-1 4.5) rotate(${turn} 962 615) translate(1 -4.5)">${shadow}</g>` : shadow;
    const b = bar.replace('rotate(24 962 615)', `rotate(${angle} 962 615)`);
    const index = `<path d="M877 614H930" stroke="#ecebe8" stroke-width="5" stroke-linecap="round" transform="rotate(${angle} 962 615)"/>`;
    layers[key] = art(wrap(`<defs>${gradient}</defs>${isDc ? dc : ''}${sh}${b}${index}`));
  }
  // White screen: x 812.5…1112.5, y 224…449 (rx 7).
  const display = rect(map({ x: 812.5, y: 224 }), map({ x: 1112.5, y: 449 }));
  // Where the app draws: the unit where the artwork printed "V" (translate(1083 430), cap height
  // 15.6 → 22 px type, bold), centred at x 1090 with room up to the screen edge; the reading
  // right of "DC", digits 140 tall with their baseline above "AUTO".
  const field = (x: number, y: number, size: number, maxWidth: number) => ({ ...map({ x, y }), size: r3(size * s), maxWidth: r3(maxWidth * s) });
  const fields = {
    unit: field(1088, 430, 22, 44),
    reading: field(982, 395, 140, 236),
  };
  const ro = r3(37.4 * s);
  const ri = r3(30.4 * s);
  const socket = (p: Pt) =>
    `<circle cx="${p.x}" cy="${p.y}" r="${ri}" fill="#100f0e"/><circle cx="${p.x}" cy="${p.y}" r="${r3(18.8 * s)}" fill="#895d29"/>` +
    `<circle cx="${p.x}" cy="${p.y}" r="${r3(13.6 * s)}" fill="#615144"/><circle cx="${p.x}" cy="${p.y}" r="${r3(11.8 * s)}" fill="#42372f"/>`;
  const pins = [
    { id: 'left-terminal', x: -30, y: 50, name: 'Left terminal (red)' },
    { id: 'center-terminal', x: 0, y: 60, name: 'GND' },
    { id: 'right-terminal', x: 30, y: 50, name: 'Right terminal (red)' },
  ];
  const left = map({ x: 851.7, y: 779 });
  const right = map({ x: 1073, y: 779 });
  if (left.x !== -30 || left.y !== 50 || right.x !== 30 || right.y !== 50) throw new Error('VEGO: red terminals are off their anchors');
  const terminals =
    ring(pins[0], ro, ri, `fill="${RED}"`) + socket(pins[0]) +
    ring(pins[1], ro, ri, `fill="${BLACK}" stroke="#9ca3af" stroke-width="0.6"`) + socket(pins[1]) +
    ring(pins[2], ro, ri, `fill="${RED}"`) + socket(pins[2]);
  const bounds = rect(map({ x: 768, y: 139 }), map({ x: 1156.6, y: 939.3 }));
  writeFileSync(
    DIR + 'vego.symbol.json',
    symbolFile({
      id: 'eim-vego',
      name: 'VEGO',
      product: 'VEGO',
      description:
        'EIM VEGO digital multimeter (product illustration). The measurement mode (V, mA, A, Ω, °C) turns the selector to its marking and sets the unit on the display; an optional reading is set per instance. Values are illustrative only.',
      keywords: ['VEGO', 'EIM', 'multimeter', 'meter', 'voltage', 'current', 'resistance', 'temperature', 'instrument'],
      ...common,
      defaultValue: 'VEGO',
      body: art(wrap(drawing)),
      pins,
      bounds,
      refPos: { x: r3(bounds.x + bounds.w / 2), y: r3(bounds.y - 10) },
      valuePos: { x: r3(bounds.x + bounds.w / 2), y: r3(bounds.y + bounds.h + 10) },
      instrument: { type: 'vego', display, layers, fields, terminals },
    }),
  );
}

// ── Zoolark (function generator / oscilloscope) ──
if (want('zoolark')) {
  // Zoolark.svg: the enclosure, a plain 800 × 800 drawing (outline x 129.5…668, y 191.1…616.5,
  // stroke 5) with the screen <path id="screen" d="M 221,269 H 469 V 512 H 221 Z"> (stroke 4).
  // Its 2 × 6 header: <g id="g16" transform="matrix(1.2600113,0,0,1.2600113,-156.39677,-83.586095)">
  // with 8 × 8 pads at x 581.5 / 601.5, y 338.5, 359.5, 380.5, 401.5, 422.5, 444.5 (rect5…rect16).
  // Labels: left column +5V, PWM, WAV, DC, CH1, CH2; right column −5V, 3.3V and four GND (the
  // ground symbol joins the right pads of rows 3–6).
  const HM = 1.2600113;
  const pad = (x: number, y: number): Pt => ({ x: HM * (x + 4) - 156.39677, y: HM * (y + 4) - 83.586095 });
  const COLS = [581.5, 601.5];
  const ROWS = [338.5, 359.5, 380.5, 401.5, 422.5, 444.5];
  // Scale: one grid step per header row (the drawn rows are 26.46 apart, the last 27.72; the
  // columns 25.2). s = 0.3772 keeps every pad centre within 0.25 units of its grid anchor
  // (largest-error fit); the header's column midpoint sits on x = 75, row 1 on y ≈ −20.
  const s = 0.3772;
  const p0 = pad((COLS[0] + COLS[1]) / 2, ROWS[0]);
  const map = (q: Pt): Pt => ({ x: r3(s * (q.x - p0.x) + 75), y: r3(s * (q.y - p0.y) - 20.16) });
  const t = map({ x: 0, y: 0 });
  const k = Math.round(s * 1e6) / 1e6;
  const wrap = (markup: string) => `<g transform="matrix(${k} 0 0 ${k} ${t.x} ${t.y})">${markup}</g>`;
  // Terminals, row by row (left, right). The four ids of the previous Zoolark keep their
  // meaning: wav, ch1, ch2 and gnd, which is the GND beside WAV (the topmost GND).
  const BROWN = '#8b5a2b';
  const YELLOW = '#f2c94c';
  const CYAN = '#27c7d9';
  const spec: [string, string, string][][] = [
    [['pos-5v', '+5V', RED], ['neg-5v', '−5V', RED]],
    [['pwm', 'PWM', GREEN], ['3v3', '3.3V', RED]],
    [['wav', 'WAV', BROWN], ['gnd', 'GND (WAV row)', BLACK]],
    [['dc', 'DC', GREEN], ['gnd-dc', 'GND (DC row)', BLACK]],
    [['ch1', 'CH1', YELLOW], ['gnd-ch1', 'GND (CH1 row)', BLACK]],
    [['ch2', 'CH2', CYAN], ['gnd-ch2', 'GND (CH2 row)', BLACK]],
  ];
  const pins: { id: string; x: number; y: number; name: string }[] = [];
  const colours: string[] = [];
  spec.forEach((row, r) =>
    row.forEach(([id, name, colour], c) => {
      const p = map(pad(COLS[c], ROWS[r]));
      const g = { x: Math.round(p.x / 10) * 10, y: Math.round(p.y / 10) * 10 };
      if (Math.hypot(g.x - p.x, g.y - p.y) > 0.5) throw new Error(`Zoolark: pad ${id} is ${Math.hypot(g.x - p.x, g.y - p.y)} from the grid`);
      pins.push({ id, ...g, name });
      colours.push(colour);
    }),
  );
  const terminals = pins.map((p, i) => dot(p, colours[i], '#f2f2f2')).join('');

  // Screens: only the screen images of the earlier product files (Zoolark_FG.svg <image id="image1-7">,
  // Zoolark_Osc.svg <image id="image1">; their grey enclosures are not used), scaled to cover the
  // screen inside its stroke (x 223…467, y 271…510; aspect kept, centred, cropped by a clip).
  const screenImage = (file: string, imageId: string) => {
    const m = new RegExp(`<image\\b[^>]*\\sid="${imageId}"[^>]*/>`).exec(layer(file));
    if (!m) throw new Error(`${file}: <image id="${imageId}"> not found`);
    return m[0];
  };
  const fg = screenImage('Zoolark_FG.svg', 'image1-7');
  const osc = screenImage('Zoolark_Osc.svg', 'image1');
  const inner = { x: 223, y: 271, w: 244, h: 239 };
  const cover = (tag: string) => {
    const aspect = attr(tag, 'height') / attr(tag, 'width');
    const w = Math.max(inner.w, inner.h / aspect);
    const h = w * aspect;
    return { x: inner.x + (inner.w - w) / 2, y: inner.y + (inner.h - h) / 2, w, h };
  };
  const clip = `<clipPath id="screen-clip"><rect x="${inner.x}" y="${inner.y}" width="${inner.w}" height="${inner.h}"/></clipPath>`;
  const img = (tag: string) => {
    const r = cover(tag);
    return `<image x="${r3(r.x)}" y="${r3(r.y)}" width="${r3(r.w)}" height="${r3(r.h)}" preserveAspectRatio="none" href="${href(tag)}"/>`;
  };
  // Function Generator screenshot: 1120 × 1119 px; measured boxes of the printed numbers.
  const fgr = cover(fg);
  const PW = 1120;
  const PH = 1119;
  const px = (x: number, y: number): Pt => ({ x: fgr.x + (x * fgr.w) / PW, y: fgr.y + (y * fgr.h) / PH });
  const patch = (x0: number, y0: number, x1: number, y1: number) => {
    const a = px(x0 - 10, y0 - 8);
    const b = px(x1 + 10, y1 + 8);
    return `<rect x="${r3(a.x)}" y="${r3(a.y)}" width="${r3(b.x - a.x)}" height="${r3(b.y - a.y)}" fill="#262626"/>`;
  };
  const patches = [patch(662, 500, 755, 553), patch(625, 713, 802, 766), patch(697, 927, 732, 980), patch(926, 710, 1037, 765)].join('');
  // Value text: centred where the original numbers were, baseline on their baseline; the
  // digits were 53 px tall (≈ 74 px type). Free width: between the labels and the units.
  const field = (cx: number, base: number, maxPx: number) => ({ ...map(px(cx, base)), size: r3((74 * fgr.w * s) / PW), maxWidth: r3((maxPx * fgr.w * s) / PW) });
  const fields = {
    amplitude: field(711, 553, 300),
    frequency: field(711, 766, 300),
    dcOffset: field(711, 980, 300),
    frequencyUnit: field(981.5, 765, 150),
  };
  const screenLayer = (markup: string) => art(wrap(`<defs>${clip}</defs><g clip-path="url(#screen-clip)">${markup}</g>`));
  const display = rect(map({ x: inner.x, y: inner.y }), map({ x: inner.x + inner.w, y: inner.y + inner.h }));
  const outline = rect(map({ x: 129.5 - 2.5, y: 191.1 - 2.5 }), map({ x: 668 + 2.5, y: 616.5 + 2.5 }));
  writeFileSync(
    DIR + 'zoolark.symbol.json',
    symbolFile({
      id: 'eim-zoolark',
      name: 'Zoolark',
      product: 'Zoolark',
      description:
        'EIM Zoolark instrument (product illustration) with a Function Generator or Oscilloscope screen, chosen per instance, and its 2 × 6 header: +5V, PWM, WAV, DC, CH1, CH2 on the left; −5V, 3.3V and four separate GND on the right. Display values are illustrative only.',
      keywords: ['Zoolark', 'EIM', 'function generator', 'signal generator', 'oscilloscope', 'instrument'],
      ...common,
      defaultValue: 'Zoolark',
      body: art(wrap(plain('Zoolark.svg'))),
      pins,
      bounds: outline,
      refPos: { x: r3(outline.x + outline.w / 2), y: r3(outline.y - 10) },
      valuePos: { x: r3(outline.x + outline.w / 2), y: r3(outline.y + outline.h + 10) },
      instrument: {
        type: 'zoolark',
        display,
        layers: {
          'function-generator': screenLayer(img(fg) + patches),
          oscilloscope: screenLayer(img(osc)),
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
