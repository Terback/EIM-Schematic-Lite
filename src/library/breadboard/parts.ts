// Breadboard Library: physical illustrations (original EIM artwork, generated here).
//
// Every part uses the common 2.54 mm pitch (PITCH = 10 units = one grid step) and ONE fixed
// footprint; pins are whole pitches apart and on the grid relative to the part origin, so a part
// fits breadboard holes in any 90° orientation. Footprints (standard through-hole dimensions):
//   - axial resistor: 4 pitches (10.16 mm) between the bent leads; body 6.3 × 2.4 mm;
//   - axial diode: 4 pitches; body 5.2 × 2.7 mm, cathode band at pin 2;
//   - ceramic disc capacitor: 2 pitches (5.08 mm);
//   - electrolytic capacitor: 1 pitch (2.54 mm; 5 mm can, 11 mm tall), stripe on the − lead;
//   - 5 mm LED: 1 pitch, anode (longer lead) = pin 1;
//   - TO-92: 3 holes in a row 1 pitch apart (leads formed out from the 1.27 mm package pitch);
//   - 6 × 6 mm tactile button: 2 pitches along, 3 pitches across (straddles the channel);
//   - generic DIP: 1 pitch pin spacing, rows 3 pitches (7.62 mm) apart, 4–20 pins.
// Radial parts are drawn as Fritzing-style front views standing on their leads; axial parts,
// DIP packages and the button are drawn from above. Bodies are never stretched to fit.

import type { PinDef, PhysicalDef, Rect, SymbolDef } from '../../types';
import { breadboardArtwork, breadboardLayout, breadboardPins, UNITS_PER_MM, type BreadboardKind } from './geometry';

export const BREADBOARD_CATEGORIES = ['Breadboards', 'Passive Components', 'Semiconductors', 'Integrated Circuits', 'Switches & Controls'];

const n = (v: number) => String(Math.round(v * 100) / 100);
const mm = (v: number) => v * UNITS_PER_MM;
const LEAD = '#a3a6ab';
const LEAD_DARK = '#7d8086';
const lead = (x1: number, y1: number, x2: number, y2: number, w = 1.3) =>
  `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${LEAD}" stroke-width="${w}" stroke-linecap="round"/>`;
const tip = (x: number, y: number) => `<circle cx="${n(x)}" cy="${n(y)}" r="0.9" fill="${LEAD_DARK}" stroke="none"/>`;

interface PartSpec {
  id: string;
  name: string;
  category: string;
  refPrefix: string;
  defaultValue: string;
  body: string;
  colorBody?: string;
  pins: PinDef[];
  bounds: Rect;
  refPos: { x: number; y: number };
  valuePos: { x: number; y: number };
  keywords: string[];
  description: string;
  physical?: Omit<PhysicalDef, 'kind'>;
  hideRef?: boolean;
  hideValue?: boolean;
}

const part = (p: PartSpec): SymbolDef => ({
  ...p,
  kind: 'builtin',
  representation: 'illustration',
  physical: { kind: 'part', ...(p.physical ?? {}) },
  hideRef: p.hideRef ?? true,
  // Physical parts show their value on the part itself (bands, DIP / TO-92 marking) or not at
  // all: the value text label starts hidden (Properties can show it).
  hideValue: true,
});

// ── Breadboards ──

function breadboard(kind: BreadboardKind): SymbolDef {
  const L = breadboardLayout(kind);
  const holes = L.holes.length;
  return {
    id: kind === 'half' ? 'bb-half-400' : 'bb-full-830',
    name: kind === 'half' ? 'Half-size Breadboard (400 holes)' : 'Full-size Breadboard (830 holes)',
    category: 'Breadboards',
    refPrefix: 'BB',
    defaultValue: kind === 'half' ? '400 holes' : '830 holes',
    body: breadboardArtwork(kind),
    pins: breadboardPins(kind),
    bounds: L.body,
    refPos: { x: L.body.x + L.body.w / 2, y: L.body.y - 8 },
    valuePos: { x: L.body.x + L.body.w / 2, y: L.body.y + L.body.h + 8 },
    keywords: ['breadboard', 'solderless', 'protoboard', kind === 'half' ? 'half' : 'full', String(holes), 'physical'],
    description: `${kind === 'half' ? '30' : '63'} columns, rows A–J and four power rails: ${holes} holes at 2.54 mm pitch. Parts inserted into it move with it.`,
    kind: 'builtin',
    representation: 'illustration',
    hideRef: true,
    hideValue: true,
    physical: { kind: 'breadboard' },
  };
}

// ── Axial parts (top view) ──

const RES_BODY = '#e6cf9c';
const resW = mm(6.3);
const resH = mm(2.4);
/** Axial resistor body: rounded end caps a little wider than the middle (dog-bone). */
const resistorBody = (() => {
  const w = resW / 2;
  const h = resH / 2;
  const cap = 3.4;
  const d = `M${n(-w + cap)} ${n(-h)}C${n(-w - 0.6)} ${n(-h - 0.9)} ${n(-w - 0.6)} ${n(h + 0.9)} ${n(-w + cap)} ${n(h)}` +
    `L${n(-w + cap + 1.6)} ${n(h - 0.6)}L${n(w - cap - 1.6)} ${n(h - 0.6)}L${n(w - cap)} ${n(h)}` +
    `C${n(w + 0.6)} ${n(h + 0.9)} ${n(w + 0.6)} ${n(-h - 0.9)} ${n(w - cap)} ${n(-h)}` +
    `L${n(w - cap - 1.6)} ${n(-h + 0.6)}L${n(-w + cap + 1.6)} ${n(-h + 0.6)}Z`;
  return (
    lead(-20, 0, -w + 0.5, 0) + lead(w - 0.5, 0, 20, 0) + tip(-20, 0) + tip(20, 0) +
    `<path d="${d}" fill="${RES_BODY}" stroke="#b69a5e" stroke-width="0.6"/>` +
    `<line x1="${n(-w + 2)}" y1="${n(-h + 1.4)}" x2="${n(w - 2)}" y2="${n(-h + 1.4)}" stroke="#fff6dc" stroke-width="0.8" stroke-linecap="round" opacity="0.7"/>`
  );
})();
/** Band rectangles (drawn per instance from the value): three close together, tolerance apart. */
const resistorBands: Rect[] = [-7.6, -4.4, -1.2, 5.6].map((x) => ({ x, y: -resH / 2 + 0.35, w: 1.9, h: resH - 0.7 }));

const diodeW = mm(5.2);
const diodeH = mm(2.7);
const diodeBody =
  lead(-20, 0, -diodeW / 2, 0) + lead(diodeW / 2, 0, 20, 0) + tip(-20, 0) + tip(20, 0) +
  `<rect x="${n(-diodeW / 2)}" y="${n(-diodeH / 2)}" width="${n(diodeW)}" height="${n(diodeH)}" rx="2" fill="#2a2a2a" stroke="#111" stroke-width="0.5"/>` +
  `<rect x="${n(diodeW / 2 - 4.6)}" y="${n(-diodeH / 2)}" width="2.4" height="${n(diodeH)}" fill="#c9ccd1" stroke="none"/>` +
  `<line x1="${n(-diodeW / 2 + 2)}" y1="${n(-diodeH / 2 + 1.3)}" x2="${n(diodeW / 2 - 6)}" y2="${n(-diodeH / 2 + 1.3)}" stroke="#555" stroke-width="0.8" stroke-linecap="round"/>`;

// ── Radial parts (front view, standing on their leads; pins at y = 0) ──

const ceramicBody = (() => {
  const r = mm(2.3);
  const cy = -6 - r;
  return (
    lead(-10, 0, -3, cy + r * 0.6) + lead(10, 0, 3, cy + r * 0.6) + tip(-10, 0) + tip(10, 0) +
    `<ellipse cx="0" cy="${n(cy)}" rx="${n(r)}" ry="${n(r * 0.95)}" fill="#e09a35" stroke="#a8661b" stroke-width="0.7"/>` +
    `<ellipse cx="${n(-r * 0.3)}" cy="${n(cy - r * 0.35)}" rx="${n(r * 0.35)}" ry="${n(r * 0.2)}" fill="#f6c77d" stroke="none" opacity="0.8"/>`
  );
})();

const elecBody = (() => {
  const w = mm(5);
  const h = mm(11);
  const x = 5 - w / 2;
  const top = -6 - h;
  const stripe = x + w - 5.2;
  return (
    lead(0, 0, 0, -5) + lead(10, 0, 10, -5) + tip(0, 0) + tip(10, 0) +
    `<rect x="${n(x)}" y="${n(top)}" width="${n(w)}" height="${n(h)}" rx="2.2" fill="#24407c" stroke="#16284f" stroke-width="0.7"/>` +
    `<rect x="${n(stripe)}" y="${n(top + 1)}" width="4.2" height="${n(h - 2)}" fill="#b7c3d9" stroke="none"/>` +
    [0.3, 0.55, 0.8].map((f) => `<line x1="${n(stripe + 1.2)}" y1="${n(top + h * f)}" x2="${n(stripe + 3)}" y2="${n(top + h * f)}" stroke="#24407c" stroke-width="0.9"/>`).join('') +
    `<rect x="${n(x + 0.4)}" y="${n(top + 2.4)}" width="${n(w - 0.8)}" height="1.4" fill="#16284f" stroke="none" opacity="0.6"/>` +
    `<rect x="${n(x + 1.6)}" y="${n(top + 4)}" width="1.6" height="${n(h - 7)}" rx="0.8" fill="#4d6aa8" stroke="none" opacity="0.8"/>`
  );
})();

const ledShape = (fill: string, edge: string) => {
  const w = mm(5);
  const x = 5 - w / 2;
  const base = -7;
  const fl = mm(5.8);
  const flx = 5 - fl / 2;
  const h = mm(8.6) - mm(1);
  const top = base - mm(1) - h;
  const r = w / 2;
  return (
    // Anode (pin 1) longer: drawn with a small kink.
    `<polyline points="0,0 0,-3 1.4,-4.4 1.4,${n(base)}" fill="none" stroke="${LEAD}" stroke-width="1.3" stroke-linejoin="round"/>` +
    lead(10, 0, 10, base) + tip(0, 0) + tip(10, 0) +
    `<path d="M${n(flx)} ${n(base)}h${n(fl)}v${n(-mm(1))}h${n(-fl * 0.12)}v${n(mm(0.5))}h${n(-(fl * 0.88))}z" fill="${fill}" stroke="${edge}" stroke-width="0.6" opacity="0.92"/>` +
    `<path d="M${n(x)} ${n(base - mm(1))}V${n(top + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + w)} ${n(top + r)}V${n(base - mm(1))}Z" fill="${fill}" stroke="${edge}" stroke-width="0.6" opacity="0.88"/>` +
    `<path d="M${n(x + 2)} ${n(base - mm(1) - 1.5)}V${n(top + r)}A${n(r - 2)} ${n(r - 2)} 0 0 1 ${n(x + 5)} ${n(top + 3.2)}" fill="none" stroke="#ffffff" stroke-width="1.2" stroke-linecap="round" opacity="0.55"/>` +
    // Internal anvil (cathode side) and post: a hint of the die structure.
    `<path d="M${n(7.2)} ${n(base - mm(1))}V${n(base - 9)}h3v-2.2h-4.5" fill="none" stroke="${edge}" stroke-width="0.7" opacity="0.5"/>`
  );
};

const to92Body = (() => {
  const w = mm(4.8);
  const h = mm(4.5);
  const bottom = -6;
  const top = bottom - h;
  return (
    lead(-10, 0, -2.6, bottom) + lead(0, 0, 0, bottom) + lead(10, 0, 2.6, bottom) + tip(-10, 0) + tip(0, 0) + tip(10, 0) +
    `<path d="M${n(-w / 2)} ${n(bottom)}V${n(top + 4)}Q${n(-w / 2)} ${n(top)} ${n(-w / 2 + 4)} ${n(top)}H${n(w / 2 - 4)}Q${n(w / 2)} ${n(top)} ${n(w / 2)} ${n(top + 4)}V${n(bottom)}Z" fill="#262626" stroke="#0e0e0e" stroke-width="0.6"/>` +
    `<line x1="${n(-w / 2 + 1.5)}" y1="${n(top + 1.6)}" x2="${n(w / 2 - 1.5)}" y2="${n(top + 1.6)}" stroke="#4a4a4a" stroke-width="0.8" stroke-linecap="round"/>`
  );
})();

// ── Top-view packages ──

const buttonBody = (() => {
  const s = mm(6);
  const cx = 10;
  const cy = -15;
  const legs = [[0, 0, 0, cy + s / 2], [20, 0, 20, cy + s / 2], [0, -30, 0, cy - s / 2], [20, -30, 20, cy - s / 2]]
    .map(([x1, y1, x2, y2]) => lead(x1, y1, x2, y2, 2)).join('');
  return (
    legs + tip(0, 0) + tip(20, 0) + tip(0, -30) + tip(20, -30) +
    `<rect x="${n(cx - s / 2)}" y="${n(cy - s / 2)}" width="${n(s)}" height="${n(s)}" rx="1.4" fill="#3a3d42" stroke="#1d1f22" stroke-width="0.7"/>` +
    `<rect x="${n(cx - s / 2 + 1.6)}" y="${n(cy - s / 2 + 1.6)}" width="${n(s - 3.2)}" height="${n(s - 3.2)}" rx="1" fill="#c3c6cc" stroke="none"/>` +
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([dx, dy]) => `<circle cx="${n(cx + dx * (s / 2 - 3.2))}" cy="${n(cy + dy * (s / 2 - 3.2))}" r="0.9" fill="#7c8088" stroke="none"/>`).join('') +
    `<circle cx="${cx}" cy="${cy}" r="${n(mm(1.75))}" fill="#1f1f22" stroke="#000" stroke-width="0.5"/>` +
    `<circle cx="${n(cx - 1.6)}" cy="${n(cy - 1.6)}" r="1.6" fill="#4a4a50" stroke="none"/>`
  );
})();

/** Generic DIP: pin 1 bottom-left at the origin, counter-clockwise numbering, notch at the left. */
export const DIP_PIN_COUNTS = [4, 6, 8, 14, 16, 18, 20];
export const dipSymbolId = (pins: number) => `bb-dip-${pins}`;

function dip(pins: number): SymbolDef {
  const half = pins / 2;
  const len = (half - 1) * 10 + 10;
  const x0 = -5;
  const yTop = -27.5;
  const yBot = -2.5;
  const legs: string[] = [];
  const pinDefs: PinDef[] = [];
  for (let i = 0; i < half; i++) {
    const x = i * 10;
    legs.push(`<rect x="${n(x - 1.8)}" y="${n(yBot - 0.5)}" width="3.6" height="3.5" fill="#b9bcc2" stroke="#8a8d93" stroke-width="0.4"/>`);
    legs.push(`<rect x="${n(x - 1.8)}" y="${n(-30.5)}" width="3.6" height="3.5" fill="#b9bcc2" stroke="#8a8d93" stroke-width="0.4"/>`);
    pinDefs.push({ id: String(i + 1), x, y: 0, name: `Pin ${i + 1}` });
  }
  for (let i = 0; i < half; i++) pinDefs.push({ id: String(half + i + 1), x: (half - 1 - i) * 10, y: -30, name: `Pin ${half + i + 1}` });
  const body =
    legs.join('') + pinDefs.map((p) => tip(p.x, p.y)).join('') +
    `<rect x="${x0}" y="${yTop}" width="${len}" height="${yBot - yTop}" rx="1.2" fill="#2b2b2d" stroke="#111113" stroke-width="0.6"/>` +
    `<line x1="${n(x0 + 1.2)}" y1="${n(yTop + 1)}" x2="${n(x0 + len - 1.2)}" y2="${n(yTop + 1)}" stroke="#48484c" stroke-width="0.9" stroke-linecap="round"/>` +
    `<path d="M${x0} -18.4A3.4 3.4 0 0 1 ${x0} -11.6Z" fill="#141416" stroke="#3f3f43" stroke-width="0.5"/>` +
    `<circle cx="0" cy="-7.2" r="1.5" fill="#55555a" stroke="none"/>`;
  return part({
    id: dipSymbolId(pins),
    name: 'Generic DIP IC (physical)',
    category: 'Integrated Circuits',
    refPrefix: 'U',
    defaultValue: 'IC',
    body,
    pins: pinDefs,
    bounds: { x: x0, y: -31, w: len, h: 32 },
    refPos: { x: (half - 1) * 5, y: -38 },
    valuePos: { x: (half - 1) * 5, y: 8 },
    keywords: ['dip', 'ic', 'chip', 'package', 'generic', `dip-${pins}`, `dip${pins}`, 'ne555', 'lm358', '555', 'physical', 'breadboard'],
    description: `Black DIP-${pins} package (2.54 mm pitch, 7.62 mm rows) with an editable top label. Straddles the breadboard channel. Choose the pin count in Properties.`,
    physical: {
      dipPins: pins,
      label: { x: (half - 1) * 5, y: -15, size: 6, color: '#e6e6e6', maxWidth: len - 9 },
    },
    hideValue: true,
  });
}

const RES_H = resH / 2;

export const BREADBOARD_SYMBOLS: SymbolDef[] = [
  breadboard('half'),
  breadboard('full'),
  part({
    id: 'bb-resistor', name: 'Axial Resistor (physical)', category: 'Passive Components', refPrefix: 'R', defaultValue: '220Ω',
    body: resistorBody, pins: [{ id: '1', x: -20, y: 0 }, { id: '2', x: 20, y: 0 }],
    bounds: { x: -21, y: -RES_H - 1, w: 42, h: resH + 2 }, refPos: { x: 0, y: -11 }, valuePos: { x: 0, y: 11 },
    keywords: ['resistor', 'axial', 'carbon film', 'colour code', 'color bands', 'physical', 'breadboard'],
    description: 'Through-hole resistor, leads bent at 10.16 mm (4 holes). Colour bands follow the value when four bands can show it exactly.',
    physical: { bands: resistorBands }, hideRef: true,
  }),
  part({
    id: 'bb-cap-ceramic', name: 'Ceramic Capacitor (physical)', category: 'Passive Components', refPrefix: 'C', defaultValue: '100nF',
    body: ceramicBody, pins: [{ id: '1', x: -10, y: 0 }, { id: '2', x: 10, y: 0 }],
    bounds: { x: -11, y: -25.5, w: 22, h: 26.5 }, refPos: { x: 0, y: -31 }, valuePos: { x: 0, y: 8 },
    keywords: ['capacitor', 'ceramic', 'disc', 'physical', 'breadboard'],
    description: 'Ceramic disc capacitor, 5.08 mm lead spacing (2 holes), seen from the front.',
  }),
  part({
    id: 'bb-cap-electrolytic', name: 'Electrolytic Capacitor (physical)', category: 'Passive Components', refPrefix: 'C', defaultValue: '100µF',
    body: elecBody, pins: [{ id: '1', x: 0, y: 0, name: 'Positive (+)' }, { id: '2', x: 10, y: 0, name: 'Negative (−, stripe)' }],
    bounds: { x: -5, y: -50, w: 20, h: 51 }, refPos: { x: 5, y: -56 }, valuePos: { x: 5, y: 8 },
    keywords: ['capacitor', 'electrolytic', 'polarised', 'polarized', 'physical', 'breadboard'],
    description: 'Radial electrolytic capacitor (5 × 11 mm), 2.54 mm lead spacing; the stripe marks the negative lead (pin 2).',
  }),
  part({
    id: 'bb-led', name: 'LED 5 mm (physical)', category: 'Semiconductors', refPrefix: 'D', defaultValue: 'LED',
    body: ledShape('#e23b2e', '#9c1f17'), colorBody: ledShape('{{accent}}', '#55555a'),
    pins: [{ id: '1', x: 0, y: 0, name: 'Anode (+, longer lead)' }, { id: '2', x: 10, y: 0, name: 'Cathode (−, flat side)' }],
    bounds: { x: -7, y: -42, w: 24, h: 43 }, refPos: { x: 5, y: -48 }, valuePos: { x: 5, y: 8 },
    keywords: ['led', 'light emitting diode', '5mm', 'physical', 'breadboard'],
    description: '5 mm LED, 2.54 mm lead spacing. Pin 1 is the anode (longer lead); the flat side of the flange marks the cathode. Colour is set in Properties (illustration only).',
    hideValue: true,
  }),
  part({
    id: 'bb-diode', name: 'Axial Diode (physical)', category: 'Semiconductors', refPrefix: 'D', defaultValue: '1N4148',
    body: diodeBody, pins: [{ id: '1', x: -20, y: 0, name: 'Anode' }, { id: '2', x: 20, y: 0, name: 'Cathode (band)' }],
    bounds: { x: -21, y: -diodeH / 2 - 1, w: 42, h: diodeH + 2 }, refPos: { x: 0, y: -11 }, valuePos: { x: 0, y: 11 },
    keywords: ['diode', 'axial', 'rectifier', '1n4148', '1n4001', 'physical', 'breadboard'],
    description: 'Axial diode, leads bent at 10.16 mm (4 holes); the band marks the cathode (pin 2).',
  }),
  part({
    id: 'bb-to92', name: 'TO-92 Transistor (physical)', category: 'Semiconductors', refPrefix: 'Q', defaultValue: '2N3904',
    body: to92Body,
    pins: [{ id: '1', x: -10, y: 0, name: 'Pin 1 (left, flat face to the front)' }, { id: '2', x: 0, y: 0, name: 'Pin 2 (middle)' }, { id: '3', x: 10, y: 0, name: 'Pin 3 (right)' }],
    bounds: { x: -11, y: -24, w: 22, h: 25 }, refPos: { x: 0, y: -30 }, valuePos: { x: 0, y: 8 },
    keywords: ['transistor', 'to-92', 'to92', 'bjt', 'npn', 'pnp', '2n3904', 'bc547', 'physical', 'breadboard'],
    description: 'TO-92 package, three holes in a row (leads formed out to 2.54 mm). The pinout depends on the device: check its datasheet.',
    physical: { label: { x: 0, y: -14.5, size: 3.6, color: '#d9d9d9', maxWidth: 16 } },
    hideValue: true,
  }),
  dip(8),
  part({
    id: 'bb-button', name: 'Tactile Push Button (physical)', category: 'Switches & Controls', refPrefix: 'SW', defaultValue: 'Button',
    body: buttonBody,
    pins: [{ id: '1', x: 0, y: 0 }, { id: '2', x: 20, y: 0 }, { id: '3', x: 0, y: -30 }, { id: '4', x: 20, y: -30 }],
    bounds: { x: -1, y: -31, w: 22, h: 32 }, refPos: { x: 10, y: -38 }, valuePos: { x: 10, y: 8 },
    keywords: ['button', 'push button', 'pushbutton', 'tactile', 'switch', 'tact', 'physical', 'breadboard'],
    description: '6 × 6 mm tactile switch, legs formed to 5.08 × 7.62 mm so it straddles the breadboard channel.',
    hideValue: true,
  }),
];

/** Every Generic DIP variant (only DIP-8 is listed in the library; the others are picked in Properties). */
export const DIP_VARIANTS: SymbolDef[] = DIP_PIN_COUNTS.filter((p) => p !== 8).map(dip);
