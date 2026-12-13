// Breadboard geometry: ONE source for hole positions, hole ids and the procedural artwork of the
// two Breadboard Library boards. Pure data, no DOM.
//
// Units: the common breadboard pitch of 2.54 mm (0.1 in) is exactly one schematic grid step,
// PITCH = 10 world units (the same pitch the STEPico / STEPFPGA Board Views use). Every hole of a
// board placed on the grid therefore lies on the grid, and every physical part's pins are whole
// multiples of the pitch apart.
//
// Layout (verified against the hole coordinates of the Fritzing "Half breadboard" and
// "RSR 03MB102" 830-point breadboard definitions, fritzing-parts commit 27535f2; geometry only,
// no artwork copied): terminal rows J–F and E–A at 0.1 in, the centre channel makes E–F 0.3 in
// (DIP packages straddle it), each side has two power rails 0.3 in from the outer terminal row,
// 0.1 in apart, in groups of five holes with one missing position between groups.
// Fritzing's half board places its rail holes 0.037 in off the 0.1 in lattice; here they are on
// the lattice of the terminal strips (columns 2–30) so a straight jumper from a rail to a strip
// stays on the grid.

import type { PinDef, Point, Rect } from '../../types';

/** Physical breadboard pitch. */
export const BREADBOARD_PITCH_MM = 2.54;
/** World units per pitch (= the schematic grid, GRID). */
export const PITCH = 10;
/** World units per millimetre. */
export const UNITS_PER_MM = PITCH / BREADBOARD_PITCH_MM;

export type BreadboardKind = 'half' | 'full';

export interface Hole {
  /** Stable anchor id: "A1" … "J63" for terminal strips, "TN3" / "TP3" / "BN3" / "BP3" for rails. */
  id: string;
  /** Readable name shown in the terminal tooltip. */
  name: string;
  x: number;
  y: number;
}

export interface BreadboardLayout {
  kind: BreadboardKind;
  columns: number;
  holes: Hole[];
  /** Body outline (local coordinates). */
  body: Rect;
}

/** Terminal rows top → bottom and their y (local units; the channel lies between F and E). */
export const TERMINAL_ROWS: [string, number][] = [
  ['J', -50], ['I', -40], ['H', -30], ['G', -20], ['F', -10],
  ['E', 20], ['D', 30], ['C', 40], ['B', 50], ['A', 60],
];
/** Power rails: id prefix, readable name, y. Red (+) and blue (−) lines mark them. */
export const RAILS: { prefix: string; name: string; y: number; sign: '+' | '-' }[] = [
  { prefix: 'TN', name: 'Top − rail', y: -90, sign: '-' },
  { prefix: 'TP', name: 'Top + rail', y: -80, sign: '+' },
  { prefix: 'BN', name: 'Bottom − rail', y: 90, sign: '-' },
  { prefix: 'BP', name: 'Bottom + rail', y: 100, sign: '+' },
];

const SPEC: Record<BreadboardKind, { columns: number; mid: number; railGroups: number[] }> = {
  // 30 columns; rails: 5 groups of 5 starting at columns 2, 8, 14, 20, 26.
  half: { columns: 30, mid: 15, railGroups: [2, 8, 14, 20, 26] },
  // 63 columns; rails: 10 groups of 5 starting at columns 3, 9, … 57.
  full: { columns: 63, mid: 32, railGroups: [3, 9, 15, 21, 27, 33, 39, 45, 51, 57] },
};

export const colX = (kind: BreadboardKind, col: number) => (col - SPEC[kind].mid) * PITCH;

const layouts = new Map<BreadboardKind, BreadboardLayout>();

export function breadboardLayout(kind: BreadboardKind): BreadboardLayout {
  const hit = layouts.get(kind);
  if (hit) return hit;
  const s = SPEC[kind];
  const holes: Hole[] = [];
  for (const r of RAILS) {
    for (const g of s.railGroups) {
      for (let c = g; c < g + 5; c++) holes.push({ id: `${r.prefix}${c}`, name: `${r.name}, column ${c}`, x: colX(kind, c), y: r.y });
    }
  }
  for (const [row, y] of TERMINAL_ROWS) {
    for (let c = 1; c <= s.columns; c++) holes.push({ id: `${row}${c}`, name: `Hole ${row}${c}`, x: colX(kind, c), y });
  }
  // Body: the hole pattern centred, 0.1 in from the outer rails to the edges, plus side margins.
  const x0 = colX(kind, 1);
  const x1 = colX(kind, s.columns);
  const margin = kind === 'half' ? 17.5 : 15;
  const layout: BreadboardLayout = { kind, columns: s.columns, holes, body: { x: x0 - margin, y: -100, w: x1 - x0 + 2 * margin, h: 210 } };
  layouts.set(kind, layout);
  return layout;
}

/** Hole lookup by local position. */
const indexes = new Map<BreadboardKind, Map<string, Hole>>();
const key = (x: number, y: number) => `${Math.round(x)},${Math.round(y)}`;

export function holeAtLocal(kind: BreadboardKind, p: Point, eps = 0.05): Hole | null {
  let idx = indexes.get(kind);
  if (!idx) {
    idx = new Map(breadboardLayout(kind).holes.map((h) => [key(h.x, h.y), h]));
    indexes.set(kind, idx);
  }
  const h = idx.get(key(p.x, p.y));
  return h && Math.abs(h.x - p.x) <= eps && Math.abs(h.y - p.y) <= eps ? h : null;
}

export function breadboardPins(kind: BreadboardKind): PinDef[] {
  return breadboardLayout(kind).holes.map((h) => ({ id: h.id, x: h.x, y: h.y, name: h.name }));
}

// ───────────────────────── Artwork (original, procedural) ─────────────────────────

const n = (v: number) => String(Math.round(v * 100) / 100);
const HOLE = 3.4;
const RECESS = 5.2;

function squares(pts: Hole[], size: number, r: number): string {
  const h = size / 2;
  return pts
    .map((p) => `M${n(p.x - h + r)} ${n(p.y - h)}h${n(size - 2 * r)}q${r} 0 ${r} ${r}v${n(size - 2 * r)}q0 ${r} ${-r} ${r}h${n(-(size - 2 * r))}q${-r} 0 ${-r} ${-r}v${n(-(size - 2 * r))}q0 ${-r} ${r} ${-r}z`)
    .join('');
}

function text(x: number, y: number, s: string, size: number, fill: string, anchor = 'middle'): string {
  return `<text x="${n(x)}" y="${n(y)}" font-size="${size}" font-family="Arial, Helvetica, sans-serif" text-anchor="${anchor}" dominant-baseline="central" fill="${fill}" stroke="none">${s}</text>`;
}

/** Top-down breadboard artwork: off-white body, recessed dark holes, channel, rails, labels. */
export function breadboardArtwork(kind: BreadboardKind): string {
  const L = breadboardLayout(kind);
  const b = L.body;
  const s = SPEC[kind];
  const x0 = colX(kind, 1);
  const x1 = colX(kind, s.columns);
  const railX0 = colX(kind, s.railGroups[0]) - 6;
  const railX1 = colX(kind, s.railGroups[s.railGroups.length - 1] + 4) + 6;
  const parts: string[] = [];
  // Body with a soft vertical shade and a darker lower edge (depth without photo textures).
  parts.push(
    `<defs><linearGradient id="bbshade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbfbf7"/><stop offset="1" stop-color="#ebebe4"/></linearGradient></defs>`,
    `<rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}" rx="5" fill="url(#bbshade)" stroke="#c4c4ba" stroke-width="0.8"/>`,
    `<line x1="${n(b.x + 4)}" y1="${n(b.y + b.h - 0.9)}" x2="${n(b.x + b.w - 4)}" y2="${n(b.y + b.h - 0.9)}" stroke="#d2d2c8" stroke-width="1.2"/>`,
  );
  // Rail strips are separated from the terminal area by a shallow groove.
  for (const y of [-68, 78]) parts.push(`<line x1="${n(b.x + 3)}" y1="${y}" x2="${n(b.x + b.w - 3)}" y2="${y}" stroke="#dcdcd2" stroke-width="1"/>`);
  // Centre channel (DIP packages straddle it).
  parts.push(`<rect x="${n(b.x + 3)}" y="1.5" width="${n(b.w - 6)}" height="7" rx="1.5" fill="#deded5" stroke="#cfcfc5" stroke-width="0.6"/>`);
  // Rail markings: red line beside each + row, blue line beside each − row, signs at both ends.
  const mark = (y: number, color: string) =>
    `<line x1="${n(railX0)}" y1="${y}" x2="${n(railX1)}" y2="${y}" stroke="${color}" stroke-width="1.1" stroke-linecap="round"/>`;
  parts.push(mark(-96, '#2f6fd8'), mark(-73.5, '#d83a32'), mark(83.5, '#2f6fd8'), mark(106 - 1.5, '#d83a32'));
  for (const r of RAILS) {
    const col = r.sign === '+' ? '#d83a32' : '#2f6fd8';
    const glyph = r.sign === '+' ? '+' : '−';
    parts.push(text(railX0 - 6, r.y, glyph, 6.5, col), text(railX1 + 6, r.y, glyph, 6.5, col));
  }
  // Holes: a light recess under a dark square.
  parts.push(`<path d="${squares(L.holes, RECESS, 1.2)}" fill="#e6e6de" stroke="none"/>`);
  parts.push(`<path d="${squares(L.holes, HOLE, 0.8)}" fill="#4a4a46" stroke="none"/>`);
  // Column numbers (1, 5, 10 …) above J and below A; row letters at both ends.
  for (let c = 1; c <= s.columns; c++) {
    if (c !== 1 && c % 5) continue;
    parts.push(text(colX(kind, c), -60.5, String(c), 4.6, '#85857c'), text(colX(kind, c), 70.5, String(c), 4.6, '#85857c'));
  }
  for (const [row, y] of TERMINAL_ROWS) parts.push(text(x0 - 9, y, row, 4.8, '#85857c'), text(x1 + 9, y, row, 4.8, '#85857c'));
  return parts.join('');
}
