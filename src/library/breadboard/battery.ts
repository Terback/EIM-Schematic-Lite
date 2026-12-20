// Battery packs for breadboard builds (V2): five fixed configurations, one symbol each, original
// artwork drawn here (seen from above). AA holders hold nominal 1.5 V cells in series; the 9 V
// battery has a snap connector. Every configuration has the same two pins at the same place — the
// tips of its red (+, pin 1) and black (−, pin 2) flexible leads — so changing the configuration
// (Properties, `swapSymbol`) keeps wires and moved lead tips. The leads are ordinary stretchable
// leads (`physical.leads`, tool B): their tips snap to breadboard holes and are the electrical
// contacts. Simulation: the ideal DC voltage source (`vdc`), its voltage taken from the
// configuration, never from the editable value text (sim/models/physical.ts, compile.ts).
import type { LeadDef, SymbolDef } from '../../types';

export interface BatteryPack {
  id: string;
  /** Selector text, e.g. "2 × AA — 3.0 V". */
  label: string;
  /** Short value text (BOM / value label), e.g. "2×AA 3V". */
  value: string;
  volts: number;
  cells: number;
  kind: 'aa' | '9v';
}

export const BATTERY_PACKS: BatteryPack[] = [
  { id: 'bb-battery-1aa', label: '1 × AA — 1.5 V', value: '1×AA 1.5V', volts: 1.5, cells: 1, kind: 'aa' },
  { id: 'bb-battery-2aa', label: '2 × AA — 3.0 V', value: '2×AA 3V', volts: 3, cells: 2, kind: 'aa' },
  { id: 'bb-battery-3aa', label: '3 × AA — 4.5 V', value: '3×AA 4.5V', volts: 4.5, cells: 3, kind: 'aa' },
  { id: 'bb-battery-4aa', label: '4 × AA — 6.0 V', value: '4×AA 6V', volts: 6, cells: 4, kind: 'aa' },
  { id: 'bb-battery-9v', label: '9V Battery — 9.0 V', value: '9V battery', volts: 9, cells: 1, kind: '9v' },
];
/** The configuration listed in the Breadboard Library (the others are chosen in Properties). */
export const BATTERY_DEFAULT_ID = 'bb-battery-2aa';

/** The battery configuration of a symbol (an `--earlier` copy included), else undefined. */
export const batteryPackOf = (symbolId: string): BatteryPack | undefined => {
  const base = symbolId.replace(/--earlier(-\d+)?$/, '');
  return BATTERY_PACKS.find((b) => b.id === base);
};

const MM = 10 / 2.54;
const f = (v: number) => String(Math.round(v * 100) / 100);
/**
 * Lead tips: − at the origin, + one pitch below: two adjacent rail rows, as the breadboard marks
 * them (− row above the + row, top and bottom rails alike).
 */
const TIP_NEG = { x: 0, y: 0 };
const TIP_POS = { x: 0, y: 10 };
/** The leads leave the holder / snap this far left of the tips. */
const EXIT_X = -50;
const MID_Y = 5;
const RED = '#d62d2d';
const BLACK = '#1b1d21';

function leadsFrom(yPos: number, yNeg: number): LeadDef[] {
  return [
    { pin: '1', path: [{ x: EXIT_X, y: yPos }, TIP_POS], width: 2.4, color: RED },
    { pin: '2', path: [{ x: EXIT_X, y: yNeg }, TIP_NEG], width: 2.4, color: BLACK },
  ];
}

/** A cylindrical AA cell seen from above, + end on the right or left. */
function aaCell(x: number, y: number, len: number, dia: number, plusRight: boolean): string {
  const nub = 1.2 * MM;
  const capW = 3 * MM;
  const bx = plusRight ? x : x + nub;
  const bodyW = len - nub;
  const nubX = plusRight ? x + len - nub : x;
  const capX = plusRight ? bx + bodyW - capW : bx;
  const textX = bx + bodyW / 2;
  const plusX = plusRight ? bx + bodyW - capW - 9 : bx + capW + 9;
  return (
    `<rect x="${f(nubX)}" y="${f(y + dia * 0.32)}" width="${f(nub + 1)}" height="${f(dia * 0.36)}" rx="1.5" fill="url(#bat-metal)"/>` +
    `<rect x="${f(bx)}" y="${f(y)}" width="${f(bodyW)}" height="${f(dia)}" rx="${f(dia * 0.12)}" fill="url(#bat-cell)" stroke="#123a63" stroke-width="0.6"/>` +
    `<rect x="${f(capX)}" y="${f(y)}" width="${f(capW)}" height="${f(dia)}" rx="${f(dia * 0.08)}" fill="url(#bat-metal)" stroke="#8a8f96" stroke-width="0.5"/>` +
    `<rect x="${f(bx + 2)}" y="${f(y + dia * 0.16)}" width="${f(bodyW - 4)}" height="${f(dia * 0.1)}" rx="1" fill="#ffffff" fill-opacity="0.22"/>` +
    `<text x="${f(textX)}" y="${f(y + dia / 2 + 4.6)}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="13" font-weight="700" fill="#ffffff" stroke="none">AA 1.5V</text>` +
    `<text x="${f(plusX)}" y="${f(y + dia / 2 + 5.5)}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="16" font-weight="700" fill="#ffffff" stroke="none">+</text>`
  );
}

/** Coil spring contact at the − end of a cell. */
function spring(x: number, cy: number, dir: 1 | -1, h: number): string {
  let d = `M ${f(x)} ${f(cy - h / 2)}`;
  const steps = 5;
  for (let i = 1; i <= steps; i++) d += ` L ${f(x + dir * (i % 2 ? 5 : 0))} ${f(cy - h / 2 + (h * i) / steps)}`;
  return `<path d="${d}" fill="none" stroke="#c8ccd2" stroke-width="1.4" stroke-linejoin="round"/>`;
}

const DEFS =
  '<defs>' +
  '<linearGradient id="bat-cell" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1f5d9e"/><stop offset="0.35" stop-color="#3f86cf"/><stop offset="0.7" stop-color="#2a6fb6"/><stop offset="1" stop-color="#163f6b"/></linearGradient>' +
  '<linearGradient id="bat-metal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8d9299"/><stop offset="0.4" stop-color="#e3e6ea"/><stop offset="1" stop-color="#7b8087"/></linearGradient>' +
  '<linearGradient id="bat-9v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c3038"/><stop offset="0.5" stop-color="#3b414b"/><stop offset="1" stop-color="#23272e"/></linearGradient>' +
  '</defs>';

function aaHolder(p: BatteryPack): SymbolDef {
  const n = p.cells;
  const pitch = 15.4 * MM;
  const wall = 2.4 * MM;
  const inner = 57.5 * MM;
  const L = inner + 2 * wall;
  const W = n * pitch + 2 * wall;
  const x0 = EXIT_X - L;
  const y0 = MID_Y - W / 2;
  const cellLen = 50.5 * MM;
  const dia = 14.2 * MM;
  let s = DEFS;
  s += `<rect x="${f(x0)}" y="${f(y0)}" width="${f(L)}" height="${f(W)}" rx="7" fill="#202328" stroke="#0c0d10" stroke-width="1.2"/>`;
  s += `<rect x="${f(x0 + wall)}" y="${f(y0 + wall)}" width="${f(inner)}" height="${f(W - 2 * wall)}" rx="4" fill="#2d3239"/>`;
  for (let i = 0; i < n; i++) {
    const cy = y0 + wall + pitch * (i + 0.5);
    // Series: the cells alternate direction; the first cell's + faces the lead end.
    const plusRight = i % 2 === 0;
    const cx = x0 + wall + (inner - cellLen) / 2;
    s += aaCell(cx, cy - dia / 2, cellLen, dia, plusRight);
    s += plusRight ? spring(x0 + wall + 2, cy, 1, dia * 0.6) : spring(x0 + wall + inner - 2, cy, -1, dia * 0.6);
    if (i < n - 1) s += `<line x1="${f(x0 + wall * 0.5)}" y1="${f(cy + pitch / 2)}" x2="${f(x0 + L - wall * 0.5)}" y2="${f(cy + pitch / 2)}" stroke="#16181c" stroke-width="1.6"/>`;
  }
  // Lead grommets on the end wall.
  s += `<circle cx="${f(EXIT_X - 1.5)}" cy="${f(MID_Y - 7)}" r="2.6" fill="#0c0d10"/><circle cx="${f(EXIT_X - 1.5)}" cy="${f(MID_Y + 7)}" r="2.6" fill="#0c0d10"/>`;
  return sym(p, s, leadsFrom(MID_Y + 7, MID_Y - 7), { x: x0, y: y0, w: L, h: W });
}

function nineVolt(p: BatteryPack): SymbolDef {
  const L = 48.5 * MM;
  const W = 26.5 * MM;
  const snapW = 11 * MM;
  const snapH = 19 * MM;
  const x1 = EXIT_X - snapW + 9; // battery end, under the snap
  const x0 = x1 - L;
  const y0 = MID_Y - W / 2;
  let s = DEFS;
  s += `<rect x="${f(x0)}" y="${f(y0)}" width="${f(L)}" height="${f(W)}" rx="6" fill="url(#bat-9v)" stroke="#121418" stroke-width="1.2"/>`;
  s += `<rect x="${f(x1 - 7)}" y="${f(y0 + 1)}" width="7" height="${f(W - 2)}" rx="2" fill="url(#bat-metal)"/>`;
  s += `<rect x="${f(x0 + 14)}" y="${f(y0 + 14)}" width="${f(L - 42)}" height="${f(W - 28)}" rx="5" fill="#f2b33d"/>`;
  s += `<text x="${f(x0 + 14 + (L - 42) / 2)}" y="${f(MID_Y + 12)}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="34" font-weight="800" fill="#1d1f23" stroke="none">9V</text>`;
  s += `<rect x="${f(EXIT_X - snapW)}" y="${f(MID_Y - snapH / 2)}" width="${f(snapW)}" height="${f(snapH)}" rx="5" fill="#16181c" stroke="#000000" stroke-width="1"/>`;
  s += `<rect x="${f(EXIT_X - snapW + 6)}" y="${f(MID_Y - snapH / 2 + 6)}" width="${f(snapW - 14)}" height="${f(snapH - 12)}" rx="3" fill="#2a2d33"/>`;
  s += `<text x="${f(x1 - 16)}" y="${f(MID_Y - W / 2 + 18)}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="12" font-weight="700" fill="#ffffff" stroke="none">+</text>`;
  s += `<text x="${f(x1 - 16)}" y="${f(MID_Y + W / 2 - 8)}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="12" font-weight="700" fill="#ffffff" stroke="none">−</text>`;
  return sym(p, s, leadsFrom(MID_Y + 5, MID_Y - 5), { x: x0, y: y0, w: EXIT_X - x0, h: W });
}

function sym(p: BatteryPack, body: string, leads: LeadDef[], box: { x: number; y: number; w: number; h: number }): SymbolDef {
  const top = Math.min(box.y, -3);
  const bottom = Math.max(box.y + box.h, 13);
  return {
    id: p.id,
    name: p.id === BATTERY_DEFAULT_ID ? 'Battery Pack (physical)' : `Battery Pack ${p.label.replace(/ — .*/, '')} (physical)`,
    kind: 'builtin',
    category: 'Power',
    refPrefix: 'BT',
    defaultValue: p.value,
    representation: 'illustration',
    description: `${p.label}${p.kind === 'aa' ? ` (${p.cells} nominal 1.5 V AA cell${p.cells > 1 ? 's' : ''} in series)` : ''}. Red lead = +, black lead = −: press B to move a lead tip into a breadboard hole. Choose 1–4 × AA or a 9 V battery in Properties; for an adjustable voltage use EIM MEGO.`,
    keywords: ['battery', 'battery pack', 'battery holder', 'AA', '9V', 'cell', 'power', 'physical', 'breadboard'],
    body,
    pins: [
      { id: '1', x: TIP_POS.x, y: TIP_POS.y, name: 'Red lead (+)' },
      { id: '2', x: TIP_NEG.x, y: TIP_NEG.y, name: 'Black lead (−)' },
    ],
    bounds: { x: box.x - 1, y: top - 1, w: -box.x + 4, h: bottom - top + 2 },
    refPos: { x: box.x + box.w / 2, y: box.y - 10 },
    valuePos: { x: box.x + box.w / 2, y: box.y + box.h + 14 },
    physical: { kind: 'part', leads },
    hideRef: true,
    hideValue: true,
  };
}

export const BATTERY_SYMBOLS: SymbolDef[] = BATTERY_PACKS.map((p) => (p.kind === 'aa' ? aaHolder(p) : nineVolt(p)));
/** Listed in the Breadboard Library. */
export const BATTERY_LISTED: SymbolDef = BATTERY_SYMBOLS.find((s) => s.id === BATTERY_DEFAULT_ID)!;
/** Reachable through Properties (and files), not listed. */
export const BATTERY_VARIANTS: SymbolDef[] = BATTERY_SYMBOLS.filter((s) => s.id !== BATTERY_DEFAULT_ID);
