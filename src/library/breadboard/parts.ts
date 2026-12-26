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
//   - generic DIP: 1 pitch pin spacing, rows 3 pitches (7.62 mm) apart, 4–20 pins;
//   - 3-pin slide switch (SPDT, miniature): 3 pins in a row 1 pitch apart, body 8.6 × 3.6 mm;
//   - TO-220 MOSFET: 3 leads 1 pitch apart (the package's own 2.54 mm lead pitch), body
//     10 × 9 mm, tab 6.3 mm with a 3.7 mm hole;
//   - 12 mm passive buzzer: 2 pins 3 pitches (7.62 mm) apart (real buzzers: about 6.5–7.6 mm);
//   - 9.7 mm electret microphone capsule: 2 pins 1 pitch apart.
// Radial parts (and the TO-220 MOSFET) are drawn as Fritzing-style front views standing on their
// leads; axial parts, DIP packages, the button and the slide switch are drawn from above. The
// buzzer and the microphone (v0.9.4) are short cylinders seen from slightly above the front: a
// nearly circular top face, a small visible sidewall, and both leads showing below the can down
// to their tips at the pins. Bodies are never stretched to fit.

import { BATTERY_LISTED } from './battery';
import type { LeadDef, PinDef, PhysicalDef, Point, Rect, SymbolDef } from '../../types';
import { breadboardArtwork, breadboardLayout, breadboardPins, UNITS_PER_MM, type BreadboardKind } from './geometry';
import { DIGITAL_DEVICES, IC_DEVICES, icSymbolIds, type IcDevice } from '../ics/devices';
import { DIGITAL_CATEGORY } from '../ics/digital';
import { seg7PartBody, seg7PartPins, SEG7_PART_ID } from '../builtin/seg7';

export const BREADBOARD_CATEGORIES = ['Breadboards', 'Power', 'Passive Components', 'Semiconductors', 'Integrated Circuits', 'Switches & Controls', 'Audio'];

const n = (v: number) => String(Math.round(v * 100) / 100);
const mm = (v: number) => v * UNITS_PER_MM;
const LEAD = '#a3a6ab';
const LEAD_DARK = '#7d8086';
const lead = (x1: number, y1: number, x2: number, y2: number, w = 1.3) =>
  `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${LEAD}" stroke-width="${w}" stroke-linecap="round"/>`;
const tip = (x: number, y: number) => `<circle cx="${n(x)}" cy="${n(y)}" r="0.9" fill="${LEAD_DARK}" stroke="none"/>`;
/**
 * Stretchable leads (v0.9.4): drawn per instance below the body (editor/geometry/leads.ts), so an
 * instance can move each tip. `path` runs from the body to the tip (= the pin).
 */
const leads = (...paths: Point[][]): LeadDef[] => paths.map((path, i) => ({ pin: String(i + 1), path }));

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
    `<path d="${d}" fill="${RES_BODY}" stroke="#b69a5e" stroke-width="0.6"/>` +
    `<line x1="${n(-w + 2)}" y1="${n(-h + 1.4)}" x2="${n(w - 2)}" y2="${n(-h + 1.4)}" stroke="#fff6dc" stroke-width="0.8" stroke-linecap="round" opacity="0.7"/>`
  );
})();
/** Band rectangles (drawn per instance from the value): three close together, tolerance apart. */
const resistorLeads = leads([{ x: -resW / 2 + 0.5, y: 0 }, { x: -20, y: 0 }], [{ x: resW / 2 - 0.5, y: 0 }, { x: 20, y: 0 }]);
const resistorBands: Rect[] = [-7.6, -4.4, -1.2, 5.6].map((x) => ({ x, y: -resH / 2 + 0.35, w: 1.9, h: resH - 0.7 }));

const diodeW = mm(5.2);
const diodeH = mm(2.7);
const diodeLeads = leads([{ x: -diodeW / 2, y: 0 }, { x: -20, y: 0 }], [{ x: diodeW / 2, y: 0 }, { x: 20, y: 0 }]);
const diodeBody =
  `<rect x="${n(-diodeW / 2)}" y="${n(-diodeH / 2)}" width="${n(diodeW)}" height="${n(diodeH)}" rx="2" fill="#2a2a2a" stroke="#111" stroke-width="0.5"/>` +
  `<rect x="${n(diodeW / 2 - 4.6)}" y="${n(-diodeH / 2)}" width="2.4" height="${n(diodeH)}" fill="#c9ccd1" stroke="none"/>` +
  `<line x1="${n(-diodeW / 2 + 2)}" y1="${n(-diodeH / 2 + 1.3)}" x2="${n(diodeW / 2 - 6)}" y2="${n(-diodeH / 2 + 1.3)}" stroke="#555" stroke-width="0.8" stroke-linecap="round"/>`;

/**
 * Zener diode (V2.1.5): DO-35 glass body (4.3 × 1.9 mm, typical), amber glass with the lead slugs
 * and die visible inside and a black band at the cathode (pin 2). Original artwork. Leads bent at
 * 10.16 mm (4 holes) like the axial diode.
 */
const zenW = mm(4.3);
const zenH = mm(1.9);
const zenerLeads = leads([{ x: -zenW / 2, y: 0 }, { x: -20, y: 0 }], [{ x: zenW / 2, y: 0 }, { x: 20, y: 0 }]);
const zenerBody = (() => {
  const w = zenW / 2;
  const h = zenH / 2;
  const slug = h * 0.55;
  return (
    `<rect x="${n(-w)}" y="${n(-h)}" width="${n(zenW)}" height="${n(zenH)}" rx="${n(h * 0.9)}" fill="#f2b552" stroke="#a86a1e" stroke-width="0.5"/>` +
    [-1, 1].map((s) => `<rect x="${n(s < 0 ? -w + 0.9 : w - 4.1)}" y="${n(-slug)}" width="3.2" height="${n(2 * slug)}" rx="0.6" fill="#a7adb4" stroke="none"/>`).join('') +
    `<rect x="-1.2" y="${n(-slug * 0.8)}" width="2.4" height="${n(1.6 * slug)}" fill="#7a4710" stroke="none"/>` +
    `<rect x="${n(w - 5.2)}" y="${n(-h)}" width="2.6" height="${n(zenH)}" fill="#1d1d1f" stroke="none"/>` +
    `<line x1="${n(-w + 2)}" y1="${n(-h + 1.1)}" x2="${n(w - 6)}" y2="${n(-h + 1.1)}" stroke="#fff1cf" stroke-width="0.8" stroke-linecap="round" opacity="0.8"/>`
  );
})();

/**
 * Axial inductor (V2): a moulded, green epoxy-coated body with rounded ends (the common
 * through-hole "colour-coded" style, drawn without bands: the value is not encoded). Original
 * artwork. Leads bent at 10.16 mm (4 holes) like the axial resistor.
 */
const indW = mm(7.6);
const indH = mm(3.3);
const axialInductorLeads = leads([{ x: -indW / 2 + 0.5, y: 0 }, { x: -20, y: 0 }], [{ x: indW / 2 - 0.5, y: 0 }, { x: 20, y: 0 }]);
const axialInductorBody = (() => {
  const w = indW / 2;
  const h = indH / 2;
  return (
    `<rect x="${n(-w)}" y="${n(-h)}" width="${n(indW)}" height="${n(indH)}" rx="${n(h * 0.85)}" fill="#3e8e5c" stroke="#245a39" stroke-width="0.6"/>` +
    [-1, 1].map((s) => `<line x1="${n(s * (w - 4.2))}" y1="${n(-h + 0.9)}" x2="${n(s * (w - 4.2))}" y2="${n(h - 0.9)}" stroke="#2f7049" stroke-width="0.8"/>`).join('') +
    `<line x1="${n(-w + 3)}" y1="${n(-h + 1.5)}" x2="${n(w - 3)}" y2="${n(-h + 1.5)}" stroke="#a6dbb8" stroke-width="0.9" stroke-linecap="round" opacity="0.7"/>`
  );
})();

/**
 * Radial inductor (V2): a ferrite drum core standing on its two leads (5.08 mm spacing, 2 holes),
 * seen from the front: dark flanges top and bottom, copper winding between them. Original artwork.
 */
const RIND = { w: mm(8), h: mm(9.5), bottom: -5, flange: 2.6 };
const radialInductorLeads = leads([{ x: -10, y: RIND.bottom }, { x: -10, y: 0 }], [{ x: 10, y: RIND.bottom }, { x: 10, y: 0 }]);
const radialInductorBody = (() => {
  const { w, h, bottom, flange } = RIND;
  const top = bottom - h;
  const coreW = w - 5;
  const turns: string[] = [];
  for (let y = top + flange + 1.4; y < bottom - flange - 0.6; y += 1.7) turns.push(`M${n(-coreW / 2 + 0.4)} ${n(y)}H${n(coreW / 2 - 0.4)}`);
  return (
    `<defs><linearGradient id="indcopper" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8a4a1c"/>` +
    `<stop offset="0.35" stop-color="#e09a5a"/><stop offset="0.6" stop-color="#b8692e"/><stop offset="1" stop-color="#6f3a14"/></linearGradient></defs>` +
    `<rect x="${n(-coreW / 2)}" y="${n(top + flange)}" width="${n(coreW)}" height="${n(h - 2 * flange)}" fill="url(#indcopper)" stroke="#6f3a14" stroke-width="0.5"/>` +
    `<path d="${turns.join('')}" stroke="#5e3010" stroke-width="0.45" opacity="0.65" fill="none"/>` +
    [top, bottom - flange].map((y) => `<rect x="${n(-w / 2)}" y="${n(y)}" width="${n(w)}" height="${flange}" rx="0.8" fill="#38383c" stroke="#18181a" stroke-width="0.6"/>`).join('') +
    `<line x1="${n(-w / 2 + 1.5)}" y1="${n(top + 0.8)}" x2="${n(w / 2 - 1.5)}" y2="${n(top + 0.8)}" stroke="#6a6a70" stroke-width="0.6" stroke-linecap="round"/>`
  );
})();

// ── Radial parts (front view, standing on their leads; pins at y = 0) ──

const CER_R = mm(2.3);
const ceramicLeads = leads([{ x: -3, y: -6 - CER_R * 0.4 }, { x: -10, y: 0 }], [{ x: 3, y: -6 - CER_R * 0.4 }, { x: 10, y: 0 }]);
const ceramicBody = (() => {
  const r = CER_R;
  const cy = -6 - r;
  return (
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
    // Leads (anode = pin 1, longer, with a small kink): physical.leads (ledLeads).
    `<path d="M${n(flx)} ${n(base)}h${n(fl)}v${n(-mm(1))}h${n(-fl * 0.12)}v${n(mm(0.5))}h${n(-(fl * 0.88))}z" fill="${fill}" stroke="${edge}" stroke-width="0.6" opacity="0.92"/>` +
    `<path d="M${n(x)} ${n(base - mm(1))}V${n(top + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + w)} ${n(top + r)}V${n(base - mm(1))}Z" fill="${fill}" stroke="${edge}" stroke-width="0.6" opacity="0.88"/>` +
    `<path d="M${n(x + 2)} ${n(base - mm(1) - 1.5)}V${n(top + r)}A${n(r - 2)} ${n(r - 2)} 0 0 1 ${n(x + 5)} ${n(top + 3.2)}" fill="none" stroke="#ffffff" stroke-width="1.2" stroke-linecap="round" opacity="0.55"/>` +
    // Internal anvil (cathode side) and post: a hint of the die structure.
    `<path d="M${n(7.2)} ${n(base - mm(1))}V${n(base - 9)}h3v-2.2h-4.5" fill="none" stroke="${edge}" stroke-width="0.7" opacity="0.5"/>`
  );
};

const ledLeads = leads(
  [{ x: 1.4, y: -7 }, { x: 1.4, y: -4.4 }, { x: 0, y: -3 }, { x: 0, y: 0 }],
  [{ x: 10, y: -7 }, { x: 10, y: 0 }],
);

const to92Body = (() => {
  const w = mm(4.8);
  const h = mm(4.5);
  const bottom = -6;
  const top = bottom - h;
  return (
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

/**
 * Miniature SPDT slide switch from above: metal shell over the three pins (x −10 / 0 / 10), a slot
 * along the long side; the knob is drawn per instance (physicalRender) at the left or right end.
 */
const SLIDE = { w: mm(8.6), h: mm(3.6), slot: mm(5), knob: mm(2) };
const slideSwitchBody = (() => {
  const { w, h, slot } = SLIDE;
  return (
    `<rect x="${n(-w / 2)}" y="${n(-h / 2)}" width="${n(w)}" height="${n(h)}" rx="1" fill="#c9ccd1" stroke="#8e9198" stroke-width="0.7"/>` +
    `<rect x="${n(-w / 2 + 1.2)}" y="${n(-h / 2 + 1.2)}" width="${n(w - 2.4)}" height="${n(h - 2.4)}" rx="0.6" fill="none" stroke="#e3e5e8" stroke-width="0.6"/>` +
    `<rect x="${n(-slot / 2)}" y="-2.6" width="${n(slot)}" height="5.2" rx="0.8" fill="#5b5e64" stroke="#3f4146" stroke-width="0.5"/>` +
    [-1, 1].map((sx) => `<circle cx="${n(sx * (w / 2 - 3))}" cy="0" r="1.1" fill="#a4a7ad" stroke="#7d8086" stroke-width="0.4"/>`).join('')
  );
})();
const slideKnobX = (SLIDE.slot - SLIDE.knob) / 2;

/**
 * Trimmer potentiometer seen from above (V2): square body, round adjuster with a slot, three pins
 * in one row along the lower edge (pin 2, the middle one, is the wiper). Original artwork.
 */
const TRIM = { s: mm(9.5), knob: mm(3.4), bottom: 4 };
const trimpotBody = (() => {
  const { s, knob, bottom } = TRIM;
  const cy = bottom - s / 2;
  return (
    `<rect x="${n(-s / 2)}" y="${n(bottom - s)}" width="${n(s)}" height="${n(s)}" rx="1.2" fill="#2f6fd0" stroke="#1d4f9e" stroke-width="0.7"/>` +
    `<circle cx="0" cy="${n(cy)}" r="${n(knob)}" fill="#e8e3d3" stroke="#b9b29c" stroke-width="0.6"/>` +
    `<path d="M${n(-knob * 0.7)} ${n(cy)}H${n(knob * 0.7)}M0 ${n(cy - knob * 0.7)}V${n(cy + knob * 0.7)}" stroke="#8d866f" stroke-width="1.1" stroke-linecap="round"/>` +
    [-10, 0, 10].map((x) => `<circle cx="${x}" cy="0" r="1.2" fill="#c7c9cd" stroke="#8e9198" stroke-width="0.4"/>`).join('')
  );
})();

/** TO-220 MOSFET, front view standing on its leads (pins at y = 0), metal tab with hole on top. */
const TO220 = { w: mm(10), body: mm(9), tab: mm(6.3), hole: mm(3.7) / 2, leads: 8 };
const to220Body = (() => {
  const { w, body, tab, hole, leads } = TO220;
  const bodyTop = -leads - body;
  const tabTop = bodyTop - tab;
  const hy = tabTop + tab / 2;
  const legs = [-10, 0, 10]
    .map((x) => lead(x, 0, x, -leads + 2, 2.2) + `<rect x="${n(x - 2.6)}" y="${n(-leads - 0.2)}" width="5.2" height="3" fill="${LEAD}" stroke="${LEAD_DARK}" stroke-width="0.4"/>` + tip(x, 0))
    .join('');
  return (
    legs +
    `<path d="M${n(-w / 2)} ${n(bodyTop + 0.5)}V${n(tabTop + 1.5)}Q${n(-w / 2)} ${n(tabTop)} ${n(-w / 2 + 1.5)} ${n(tabTop)}H${n(w / 2 - 1.5)}Q${n(w / 2)} ${n(tabTop)} ${n(w / 2)} ${n(tabTop + 1.5)}V${n(bodyTop + 0.5)}Z` +
    `M${n(-hole)} ${n(hy)}a${n(hole)} ${n(hole)} 0 1 0 ${n(2 * hole)} 0a${n(hole)} ${n(hole)} 0 1 0 ${n(-2 * hole)} 0Z" fill="#c5c8cd" stroke="#8c8f95" stroke-width="0.6" fill-rule="evenodd"/>` +
    `<circle cx="0" cy="${n(hy)}" r="${n(hole + 0.6)}" fill="none" stroke="#a7aab0" stroke-width="0.6"/>` +
    `<rect x="${n(-w / 2)}" y="${n(bodyTop)}" width="${n(w)}" height="${n(body)}" rx="0.8" fill="#232325" stroke="#0e0e10" stroke-width="0.6"/>` +
    `<line x1="${n(-w / 2 + 1.5)}" y1="${n(bodyTop + 1.3)}" x2="${n(w / 2 - 1.5)}" y2="${n(bodyTop + 1.3)}" stroke="#46464a" stroke-width="0.9" stroke-linecap="round"/>`
  );
})();

/**
 * A short upright cylinder seen from slightly above the front (v0.9.4): top face an ellipse
 * (ry = r × CYL_K, nearly circular), `side` units of sidewall below it, standing `lift` units
 * above the pin row on its leads. `pinXs` are the lead tips (pins, y = 0): each lead runs up to
 * the can's bottom face and is drawn first, so the can hides its upper part; at least `lift`
 * units of every lead stay visible below the can. Returns the geometry for the artwork.
 */
const CYL_K = 0.8;
function cylinder(cx: number, r: number, side: number, lift: number, pinXs: number[]) {
  const ry = r * CYL_K;
  // The lowest visible point of the can above a lead is the front edge of its bottom face.
  const front = Math.max(...pinXs.map((x) => ry * Math.sqrt(Math.max(0, 1 - ((x - cx) / r) ** 2))));
  const bottom = -lift - front; // bottom face centre
  const top = bottom - side; // top face centre
  const sideWall =
    `M${n(cx - r)} ${n(top)}V${n(bottom)}A${n(r)} ${n(ry)} 0 0 0 ${n(cx + r)} ${n(bottom)}V${n(top)}` +
    `A${n(r)} ${n(ry)} 0 0 1 ${n(cx - r)} ${n(top)}Z`;
  const leads = pinXs.map((x) => lead(x, 0, x, bottom, 1.4) + tip(x, 0)).join('');
  return { ry, top, bottom, sideWall, leads, bounds: { x: cx - r - 0.5, y: top - ry - 0.5, w: 2 * r + 1, h: -(top - ry) + 1.5 } };
}

/**
 * 12 mm passive buzzer: black plastic can, central sound opening, a moulded + by pin 1, two
 * leads below the can (v0.9.4; earlier a flat top view with the pins hidden under it).
 */
const BUZZ_R = mm(6);
const BUZZ = cylinder(15, BUZZ_R, 9, 6, [0, 30]);
const buzzerBody = (() => {
  const cx = 15;
  const { ry, top, sideWall, leads } = BUZZ;
  const ring = (f: number, attrs: string) => `<ellipse cx="${cx}" cy="${n(top)}" rx="${n(BUZZ_R * f)}" ry="${n(ry * f)}" ${attrs}/>`;
  const px = cx - BUZZ_R * 0.62;
  return (
    leads +
    `<defs><linearGradient id="buzzside" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0b0b0d"/>` +
    `<stop offset="0.3" stop-color="#3b3b40"/><stop offset="0.55" stop-color="#1b1b1e"/><stop offset="1" stop-color="#060607"/></linearGradient></defs>` +
    `<path d="${sideWall}" fill="url(#buzzside)" stroke="#000000" stroke-width="0.7"/>` +
    ring(1, 'fill="#232326" stroke="#000000" stroke-width="0.7"') +
    ring(0.8, 'fill="none" stroke="#38383d" stroke-width="1"') +
    ring(0.5, 'fill="#1b1b1e" stroke="#2f2f34" stroke-width="0.8"') +
    ring(0.17, 'fill="#030303" stroke="#4a4a50" stroke-width="0.6"') +
    // Moulded polarity mark (+) on the pin 1 side, as printed on common passive buzzers.
    `<path d="M${n(px - 1.8)} ${n(top)}h3.6M${n(px)} ${n(top - 1.8)}v3.6" stroke="#77777d" stroke-width="0.8" stroke-linecap="round" fill="none"/>` +
    `<path d="M${n(cx - BUZZ_R * 0.78)} ${n(top - ry * 0.35)}A${n(BUZZ_R * 0.85)} ${n(ry * 0.85)} 0 0 1 ${n(cx - BUZZ_R * 0.2)} ${n(top - ry * 0.82)}" fill="none" stroke="#5e5e64" stroke-width="1.1" stroke-linecap="round" opacity="0.7"/>`
  );
})();

/**
 * 9.7 mm electret microphone capsule: silver metal can, black felt sound inlet with its mesh, a
 * small silver sidewall and the two leads below it (v0.9.4; earlier a flat top view).
 */
const MIC_R = mm(9.7) / 2;
const MIC = cylinder(5, MIC_R, 6, 6, [0, 10]);
const micBody = (() => {
  const cx = 5;
  const { ry, top, sideWall, leads } = MIC;
  const k = ry / MIC_R;
  const felt = MIC_R - 2.4;
  const dots: string[] = [];
  for (let y = -12; y <= 12; y += 3) {
    for (let x = -12; x <= 12; x += 3) {
      if (x * x + y * y <= 13 * 13) dots.push(`M${n(cx + x - 0.35)} ${n(top + y * k)}h0.7`);
    }
  }
  return (
    leads +
    `<defs><linearGradient id="micside" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6f7278"/>` +
    `<stop offset="0.32" stop-color="#e3e5e8"/><stop offset="0.6" stop-color="#a5a8ae"/><stop offset="1" stop-color="#686b71"/></linearGradient>` +
    `<linearGradient id="mictop" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e2e4e7"/><stop offset="1" stop-color="#a3a6ac"/></linearGradient></defs>` +
    `<path d="${sideWall}" fill="url(#micside)" stroke="#6b6e74" stroke-width="0.7"/>` +
    `<ellipse cx="${cx}" cy="${n(top)}" rx="${n(MIC_R)}" ry="${n(ry)}" fill="url(#mictop)" stroke="#7f8288" stroke-width="0.7"/>` +
    `<ellipse cx="${cx}" cy="${n(top)}" rx="${n(felt)}" ry="${n(felt * k)}" fill="#202022" stroke="#55565b" stroke-width="0.5"/>` +
    `<path d="${dots.join('')}" stroke="#3b3b40" stroke-width="0.7" stroke-linecap="round" fill="none"/>` +
    `<path d="M${n(cx - MIC_R + 1.2)} ${n(top - 3)}A${n(MIC_R - 1.2)} ${n((MIC_R - 1.2) * k)} 0 0 1 ${n(cx - 4)} ${n(top - (MIC_R - 1.2) * k)}" fill="none" stroke="#f4f5f7" stroke-width="1" stroke-linecap="round" opacity="0.85"/>`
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

/**
 * C. A dedicated IC's DIP-8 package (src/library/ics/devices.ts): the Generic DIP-8 artwork,
 * seating and pin positions, with the device's datasheet pin names and its part number printed on
 * top. Pin 1 is next to the notch and the pin-1 dot.
 */
/** A description with its optional tail when both fit the 500-character limit of symbol files. */
const fit = (head: string, tail: string) => (head.length + 1 + tail.length <= 500 ? `${head} ${tail}` : head);

function icPackage(d: IcDevice): SymbolDef {
  const pins = d.dip ?? 8;
  const base = dip(pins);
  const pinList = Object.entries(d.pins).map(([n, nm]) => `${n} ${nm}`).join(', ');
  return {
    ...base,
    id: icSymbolIds(d).package,
    name: `${d.title} (DIP-${pins}, physical)`,
    ...(d.family === 'logic' ? { category: DIGITAL_CATEGORY } : {}),
    defaultValue: d.part,
    pins: base.pins.map((p) => ({ ...p, name: d.pins[p.id] })),
    // The part number is already in the name: repeating it as a keyword would rank the package
    // above the schematic symbol when searching for the part number (the symbol comes first).
    keywords: [...d.keywords.filter((k) => k.toLowerCase() !== d.part.toLowerCase()), `dip-${pins}`, `dip${pins}`, 'ic', 'chip', 'package', 'physical', 'breadboard'],
    description: fit(`${d.title} in a DIP-${pins} package (2.54 mm pitch, 7.62 mm rows): ${pinList}. Straddles the breadboard channel, pin 1 next to the notch.`, d.summary),
  };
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
    physical: { bands: resistorBands, leads: resistorLeads }, hideRef: true,
  }),
  part({
    id: 'bb-cap-ceramic', name: 'Ceramic Capacitor (physical)', category: 'Passive Components', refPrefix: 'C', defaultValue: '100nF',
    body: ceramicBody, pins: [{ id: '1', x: -10, y: 0 }, { id: '2', x: 10, y: 0 }],
    bounds: { x: -11, y: -25.5, w: 22, h: 26.5 }, refPos: { x: 0, y: -31 }, valuePos: { x: 0, y: 8 },
    keywords: ['capacitor', 'ceramic', 'disc', 'physical', 'breadboard'],
    description: 'Ceramic disc capacitor, 5.08 mm lead spacing (2 holes), seen from the front.',
    physical: { leads: ceramicLeads },
  }),
  part({
    id: 'bb-cap-electrolytic', name: 'Electrolytic Capacitor (physical)', category: 'Passive Components', refPrefix: 'C', defaultValue: '100µF',
    body: elecBody, pins: [{ id: '1', x: 0, y: 0, name: 'Positive (+)' }, { id: '2', x: 10, y: 0, name: 'Negative (−, stripe)' }],
    bounds: { x: -5, y: -50, w: 20, h: 51 }, refPos: { x: 5, y: -56 }, valuePos: { x: 5, y: 8 },
    keywords: ['capacitor', 'electrolytic', 'polarised', 'polarized', 'physical', 'breadboard'],
    description: 'Radial electrolytic capacitor (5 × 11 mm), 2.54 mm lead spacing; the stripe marks the negative lead (pin 2).',
    physical: { leads: leads([{ x: 0, y: -5 }, { x: 0, y: 0 }], [{ x: 10, y: -5 }, { x: 10, y: 0 }]) },
  }),
  part({
    id: 'bb-led', name: 'LED 5 mm (physical)', category: 'Semiconductors', refPrefix: 'D', defaultValue: 'LED',
    body: ledShape('#e23b2e', '#9c1f17'), colorBody: ledShape('{{accent}}', '#55555a'),
    pins: [{ id: '1', x: 0, y: 0, name: 'Anode (+, longer lead)' }, { id: '2', x: 10, y: 0, name: 'Cathode (−, flat side)' }],
    bounds: { x: -7, y: -42, w: 24, h: 43 }, refPos: { x: 5, y: -48 }, valuePos: { x: 5, y: 8 },
    keywords: ['led', 'light emitting diode', '5mm', 'physical', 'breadboard'],
    description: '5 mm LED, 2.54 mm lead spacing. Pin 1 is the anode (longer lead); the flat side of the flange marks the cathode. Colour is set in Properties (illustration only).',
    physical: { leads: ledLeads },
    hideValue: true,
  }),
  part({
    id: 'bb-diode', name: 'Axial Diode (physical)', category: 'Semiconductors', refPrefix: 'D', defaultValue: '1N4148',
    body: diodeBody, pins: [{ id: '1', x: -20, y: 0, name: 'Anode' }, { id: '2', x: 20, y: 0, name: 'Cathode (band)' }],
    bounds: { x: -21, y: -diodeH / 2 - 1, w: 42, h: diodeH + 2 }, refPos: { x: 0, y: -11 }, valuePos: { x: 0, y: 11 },
    keywords: ['diode', 'axial', 'rectifier', '1n4148', '1n4001', 'physical', 'breadboard'],
    description: 'Axial diode, leads bent at 10.16 mm (4 holes); the band marks the cathode (pin 2).',
    physical: { leads: diodeLeads },
  }),
  part({
    id: 'bb-to92', name: 'TO-92 Transistor (physical)', category: 'Semiconductors', refPrefix: 'Q', defaultValue: '2N3904',
    body: to92Body,
    pins: [{ id: '1', x: -10, y: 0, name: 'Pin 1 (left, flat face to the front)' }, { id: '2', x: 0, y: 0, name: 'Pin 2 (middle)' }, { id: '3', x: 10, y: 0, name: 'Pin 3 (right)' }],
    bounds: { x: -11, y: -24, w: 22, h: 25 }, refPos: { x: 0, y: -30 }, valuePos: { x: 0, y: 8 },
    keywords: ['transistor', 'to-92', 'to92', 'bjt', 'npn', 'pnp', '2n3904', 'bc547', 'physical', 'breadboard'],
    description: 'TO-92 package, three holes in a row (leads formed out to 2.54 mm). The pinout depends on the device: check its datasheet.',
    physical: {
      label: { x: 0, y: -14.5, size: 3.6, color: '#d9d9d9', maxWidth: 16 },
      leads: leads([{ x: -2.6, y: -6 }, { x: -10, y: 0 }], [{ x: 0, y: -6 }, { x: 0, y: 0 }], [{ x: 2.6, y: -6 }, { x: 10, y: 0 }]),
    },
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
  part({
    id: 'bb-slide-switch', name: 'Sliding Switch (3-pin)', category: 'Switches & Controls', refPrefix: 'SW', defaultValue: 'SPDT',
    body: slideSwitchBody,
    pins: [{ id: '1', x: -10, y: 0, name: 'Pin 1 (left)' }, { id: '2', x: 0, y: 0, name: 'Pin 2 (middle, common)' }, { id: '3', x: 10, y: 0, name: 'Pin 3 (right)' }],
    bounds: { x: -SLIDE.w / 2 - 0.5, y: -SLIDE.h / 2 - 0.5, w: SLIDE.w + 1, h: SLIDE.h + 1 }, refPos: { x: 0, y: -14 }, valuePos: { x: 0, y: 14 },
    keywords: ['switch', 'slide switch', 'sliding switch', 'spdt', 'toggle', 'ss12d00', 'physical', 'breadboard'],
    description: 'Miniature 3-pin SPDT slide switch seen from above, pins 2.54 mm apart in one row. The knob position (left / right) is set in Properties; on typical switches the middle pin connects to the pin on the knob side. Illustration only.',
    physical: { slider: { y: 0, w: SLIDE.knob, h: 7, x: { left: -slideKnobX, right: slideKnobX } } },
    hideValue: true,
  }),
  part({
    id: 'bb-potentiometer', name: 'Trimmer Potentiometer (3-pin)', category: 'Switches & Controls', refPrefix: 'RV', defaultValue: '10k',
    body: trimpotBody,
    pins: [{ id: '1', x: -10, y: 0, name: 'Pin 1 (end)' }, { id: '2', x: 0, y: 0, name: 'Pin 2 (middle, wiper)' }, { id: '3', x: 10, y: 0, name: 'Pin 3 (end)' }],
    bounds: { x: -TRIM.s / 2 - 0.5, y: TRIM.bottom - TRIM.s - 0.5, w: TRIM.s + 1, h: TRIM.s + 1 }, refPos: { x: 0, y: TRIM.bottom - TRIM.s - 6 }, valuePos: { x: 0, y: 11 },
    keywords: ['potentiometer', 'pot', 'trimmer', 'trimpot', 'variable resistor', 'preset', 'physical', 'breadboard'],
    description: 'Trimmer potentiometer seen from above, three pins 2.54 mm apart in one row; the middle pin (2) is the wiper. The value is the end-to-end resistance (e.g. 10k). While simulating, the wiper is set in the panel.',
  }),
  part({
    id: 'bb-mosfet-to220', name: 'MOSFET (TO-220, 3-pin)', category: 'Semiconductors', refPrefix: 'Q', defaultValue: 'MOSFET',
    body: to220Body,
    pins: [{ id: '1', x: -10, y: 0, name: 'Pin 1 (left)' }, { id: '2', x: 0, y: 0, name: 'Pin 2 (middle, tab)' }, { id: '3', x: 10, y: 0, name: 'Pin 3 (right)' }],
    bounds: { x: -TO220.w / 2 - 0.5, y: -TO220.leads - TO220.body - TO220.tab - 0.5, w: TO220.w + 1, h: TO220.leads + TO220.body + TO220.tab + 1.5 },
    refPos: { x: 0, y: -TO220.leads - TO220.body - TO220.tab - 6 }, valuePos: { x: 0, y: 8 },
    keywords: ['mosfet', 'transistor', 'to-220', 'to220', 'fet', 'power', 'irlz34n', 'irfz44n', 'physical', 'breadboard'],
    description: 'Generic TO-220 MOSFET seen from the front, three leads 2.54 mm apart, with an editable top label (e.g. IRLZ34N, IRFZ44N). Optional G / D / S letters show the order common to N-channel TO-220 MOSFETs such as IRLZ34N and IRFZ44N; pinouts vary, so check the datasheet.',
    physical: {
      label: { x: 0, y: -TO220.leads - TO220.body * 0.62, size: 5.5, color: '#e6e6e6', maxWidth: TO220.w - 5 },
      pinLabels: [{ x: -10, y: -TO220.leads - 4.5, text: 'G' }, { x: 0, y: -TO220.leads - 4.5, text: 'D' }, { x: 10, y: -TO220.leads - 4.5, text: 'S' }],
      pinLabelStyle: { size: 4.2, color: '#bfc2c7' },
    },
    hideValue: true,
  }),
  part({
    id: 'bb-buzzer', name: 'Passive Buzzer (2-pin)', category: 'Audio', refPrefix: 'BZ', defaultValue: 'Buzzer',
    body: buzzerBody,
    pins: [{ id: '1', x: 0, y: 0, name: 'Pin 1 (+ mark)' }, { id: '2', x: 30, y: 0, name: 'Pin 2' }],
    bounds: BUZZ.bounds, refPos: { x: 15, y: BUZZ.bounds.y - 6 }, valuePos: { x: 15, y: 8 },
    keywords: ['buzzer', 'passive buzzer', 'piezo', 'speaker', 'sound', 'beeper', 'physical', 'breadboard'],
    description: '12 mm passive buzzer seen from slightly above, pins 7.62 mm apart (3 holes; real buzzers are about 6.5–7.6 mm); the + marks pin 1. Illustration only.',
    hideValue: true,
  }),
  part({
    id: 'bb-microphone', name: 'Electret Microphone (2-pin)', category: 'Audio', refPrefix: 'MK', defaultValue: 'Mic',
    body: micBody,
    pins: [{ id: '1', x: 0, y: 0, name: 'Pin 1 (output / +)' }, { id: '2', x: 10, y: 0, name: 'Pin 2 (GND / −, case)' }],
    bounds: MIC.bounds, refPos: { x: 5, y: MIC.bounds.y - 6 }, valuePos: { x: 5, y: 8 },
    keywords: ['microphone', 'mic', 'electret', 'capsule', 'sound', 'audio', 'physical', 'breadboard'],
    description: '9.7 mm electret microphone capsule seen from slightly above, pins 2.54 mm apart. On real capsules the pin joined to the case is GND; check the part. Illustration only.',
    hideValue: true,
  }),
  // V2: the battery pack (2 × AA listed; the other configurations through Properties).
  BATTERY_LISTED,
  // V2: dedicated ICs in their DIP-8 packages (LM358 first, as before; then MCP6002, TL072,
  // LM311, NE555), simulated with the same models as their schematic symbols.
  ...IC_DEVICES.map(icPackage),
  // V2: physical inductors (after the v0.9 parts, so their order is unchanged).
  part({
    id: 'bb-inductor-axial', name: 'Axial Inductor (physical)', category: 'Passive Components', refPrefix: 'L', defaultValue: '100µH',
    body: axialInductorBody, pins: [{ id: '1', x: -20, y: 0 }, { id: '2', x: 20, y: 0 }],
    bounds: { x: -21, y: -indH / 2 - 1, w: 42, h: indH + 2 }, refPos: { x: 0, y: -12 }, valuePos: { x: 0, y: 12 },
    keywords: ['inductor', 'axial', 'choke', 'coil', 'physical', 'breadboard'],
    description: 'Through-hole axial inductor (moulded body), leads bent at 10.16 mm (4 holes). Not polarised. Set the inductance (µH, mH or H) as its value.',
    physical: { leads: axialInductorLeads },
  }),
  part({
    id: 'bb-inductor-radial', name: 'Radial Inductor (physical)', category: 'Passive Components', refPrefix: 'L', defaultValue: '1mH',
    body: radialInductorBody, pins: [{ id: '1', x: -10, y: 0 }, { id: '2', x: 10, y: 0 }],
    bounds: { x: -RIND.w / 2 - 0.5, y: RIND.bottom - RIND.h - 0.5, w: RIND.w + 1, h: RIND.h - RIND.bottom + 1.5 }, refPos: { x: 0, y: RIND.bottom - RIND.h - 6 }, valuePos: { x: 0, y: 8 },
    keywords: ['inductor', 'radial', 'drum core', 'choke', 'coil', 'physical', 'breadboard'],
    description: 'Through-hole radial (drum core) inductor, 5.08 mm lead spacing (2 holes), seen from the front. Not polarised. Set the inductance (µH, mH or H) as its value.',
    physical: { leads: radialInductorLeads },
  }),
  // V2.1.5: physical Zener diode (after the earlier parts, so their order is unchanged).
  part({
    id: 'bb-zener', name: 'Zener Diode (physical)', category: 'Semiconductors', refPrefix: 'D', defaultValue: '5V1',
    body: zenerBody, pins: [{ id: '1', x: -20, y: 0, name: 'Anode' }, { id: '2', x: 20, y: 0, name: 'Cathode (band)' }],
    bounds: { x: -21, y: -zenH / 2 - 1, w: 42, h: zenH + 2 }, refPos: { x: 0, y: -10 }, valuePos: { x: 0, y: 10 },
    keywords: ['zener', 'zener diode', 'diode', 'regulator', 'voltage reference', 'do-35', 'glass', 'physical', 'breadboard'],
    description: 'Glass (DO-35) Zener diode, leads bent at 10.16 mm (4 holes); the black band marks the cathode (pin 2). Set the Zener voltage as its value (e.g. 5V1, 3.3V, 12V). As a regulator the cathode goes to the positive side, through a series resistor.',
    physical: { leads: zenerLeads },
  }),
  // V2.2.0: digital IC packages (DIP-14 / DIP-16) and the seven-segment display.
  ...DIGITAL_DEVICES.map(icPackage),
  part({
    id: SEG7_PART_ID, name: '7-Segment Display (physical)', category: 'Displays', refPrefix: 'DS', defaultValue: 'SC56-11EWA',
    body: seg7PartBody(), pins: seg7PartPins(),
    bounds: { x: -5, y: -67.5, w: 50, h: 75 }, refPos: { x: 20, y: -73 }, valuePos: { x: 20, y: 13 },
    keywords: ['7-segment', 'seven segment', '7 segment', 'display', 'led display', 'digit', 'common cathode', 'sc56-11', 'physical', 'breadboard'],
    description: '0.56″ single-digit seven-segment LED display, common cathode (Kingbright SC56-11EWA pinout: a 7, b 6, c 4, d 2, e 1, f 9, g 10, DP 5, cathode 3 and 8; pins 1–5 along the bottom). The two rows are 15.24 mm (6 holes) apart: seat it across the channel, e.g. pins 1–5 in row C and 10–6 in row G. Every segment needs its own series resistor (about 1.9 V at 10 mA).',
  }),
];

/** Every Generic DIP variant (only DIP-8 is listed in the library; the others are picked in Properties). */
export const DIP_VARIANTS: SymbolDef[] = DIP_PIN_COUNTS.filter((p) => p !== 8).map(dip);
