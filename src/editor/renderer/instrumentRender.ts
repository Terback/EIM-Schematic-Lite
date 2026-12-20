// Per-instance display content of the EIM instruments, as plain SVG markup in symbol-local
// coordinates (drawn inside the component's orientation transform, so it moves, rotates and
// scales with the product). Fixed product colours: themes never change them. No fonts are
// embedded: numbers are seven-segment geometry; letters use common system sans-serif fonts.

import type { ComponentInstance, InstrumentField, Rect, SymbolDef } from '../../types';
import { VEGO_DIGITS, componentConfig, dualDisplayText, formatVoltage, vegoReading, type VegoShown } from '../instruments';

const f2 = (v: number) => String(Math.round(v * 100) / 100);
const DISPLAY_FONT = "'Segoe UI', Arial, Helvetica, sans-serif";

const SEGMENTS: Record<string, string> = {
  '0': 'abcdef',
  '1': 'bc',
  '2': 'abged',
  '3': 'abgcd',
  '4': 'fgbc',
  '5': 'afgcd',
  '6': 'afgedc',
  '7': 'abc',
  '8': 'abcdefg',
  '9': 'abcdfg',
  '-': 'g',
  // VEGO's over-range indication (OL) and blank cells.
  O: 'abcdef',
  L: 'def',
  ' ': '',
};

interface Cell {
  ch: string;
  dp: boolean;
}

/** "12.0" → cells 1, 2 (with point), 0. A leading point gets its own "0" cell. */
export function segmentCells(text: string): Cell[] {
  const cells: Cell[] = [];
  for (const ch of text) {
    if (ch === '.') {
      if (!cells.length) cells.push({ ch: '0', dp: false });
      cells[cells.length - 1].dp = true;
    } else cells.push({ ch, dp: false });
  }
  return cells;
}

function hexH(x1: number, x2: number, y: number, t: number): string {
  const h = t / 2;
  return `${f2(x1)},${f2(y)} ${f2(x1 + h)},${f2(y - h)} ${f2(x2 - h)},${f2(y - h)} ${f2(x2)},${f2(y)} ${f2(x2 - h)},${f2(y + h)} ${f2(x1 + h)},${f2(y + h)}`;
}
function hexV(x: number, y1: number, y2: number, t: number): string {
  const h = t / 2;
  return `${f2(x)},${f2(y1)} ${f2(x + h)},${f2(y1 + h)} ${f2(x + h)},${f2(y2 - h)} ${f2(x)},${f2(y2)} ${f2(x - h)},${f2(y2 - h)} ${f2(x - h)},${f2(y1 + h)}`;
}

/** Polygons of one digit with its top-left at (x, y). */
function digitSegments(x: number, y: number, w: number, h: number, t: number): Record<string, string> {
  const g = t * 0.12;
  const xl = x + t / 2;
  const xr = x + w - t / 2;
  const yt = y + t / 2;
  const ym = y + h / 2;
  const yb = y + h - t / 2;
  return {
    a: hexH(xl + g, xr - g, yt, t),
    g: hexH(xl + g, xr - g, ym, t),
    d: hexH(xl + g, xr - g, yb, t),
    f: hexV(xl, yt + g, ym - g, t),
    b: hexV(xr, yt + g, ym - g, t),
    e: hexV(xl, ym + g, yb - g, t),
    c: hexV(xr, ym + g, yb - g, t),
  };
}

/**
 * Seven-segment number fitted into `box` (centred). `ghost` draws the unlit segments faintly,
 * like a real LED display. Returns markup and the used width.
 */
export function sevenSegment(text: string, box: Rect, color: string, ghost?: string, aspect = 2, align: 'center' | 'end' = 'center'): string {
  const cells = segmentCells(text);
  if (!cells.length) return '';
  const gapR = 0.42; // gap between digits (holds the decimal point), in digit widths
  const n = cells.length;
  const w = Math.min(box.w / (n + (n - 1) * gapR + 0.25), box.h / aspect);
  const h = w * aspect;
  const t = w * 0.2;
  const total = n * w + (n - 1) * gapR * w;
  const x0 = align === 'end' ? box.x + box.w - total - gapR * w * 0.5 : box.x + (box.w - total) / 2;
  const y0 = box.y + (box.h - h) / 2;
  let lit = '';
  let dim = '';
  cells.forEach((cell, i) => {
    const x = x0 + i * w * (1 + gapR);
    const segs = digitSegments(x, y0, w, h, t);
    const on = SEGMENTS[cell.ch] ?? '';
    for (const k of 'abcdefg') {
      const poly = `<polygon points="${segs[k]}"/>`;
      if (on.includes(k)) lit += poly;
      else if (ghost) dim += poly;
    }
    const dp = `<circle cx="${f2(x + w + (gapR * w) / 2)}" cy="${f2(y0 + h - t / 2)}" r="${f2(t * 0.62)}"/>`;
    if (cell.dp) lit += dp;
    else if (ghost) dim += dp;
  });
  // A slight forward slant, pivoting on the baseline so the digits stay inside the box.
  const base = y0 + h;
  const slant = `translate(${f2(base * 0.08)} 0) skewX(-4.6)`;
  return (
    `<g transform="${slant}" stroke="none">` +
    (dim ? `<g fill="${ghost}">${dim}</g>` : '') +
    `<g fill="${color}">${lit}</g></g>`
  );
}

/**
 * VEGO's LCD (v0.9.4): exactly `cells` digit cells, right-aligned, plus a narrow sign position
 * on their left, so the digit size never depends on the reading and nothing overflows the box.
 * The decimal point sits between cells and takes none; the minus sign has its own position and
 * never covers a digit. Unlit segments (`ghost`) are drawn for every cell and the sign.
 */
export function lcdDigits(shown: VegoShown | string, box: Rect, color: string, ghost?: string, aspect = 1.9, cells = VEGO_DIGITS): string {
  const text = shown === 'over' ? ' OL ' : typeof shown === 'string' ? shown : shown.digits;
  const negative = typeof shown === 'object' && shown.negative;
  const cs = segmentCells(text).slice(-cells);
  while (cs.length < cells) cs.unshift({ ch: ' ', dp: false });
  const gapR = 0.42;
  const SIGN = 0.5; // sign position width, in digit widths
  const SIGN_GAP = 0.2;
  const units = SIGN + SIGN_GAP + cells + (cells - 1) * gapR + gapR / 2;
  const w = Math.min(box.w / units, box.h / aspect);
  const h = w * aspect;
  const t = w * 0.2;
  const x0 = box.x + box.w - units * w;
  const y0 = box.y + (box.h - h) / 2;
  const cell0 = x0 + (SIGN + SIGN_GAP) * w;
  let lit = '';
  let dim = '';
  const minus = `<polygon points="${hexH(x0, x0 + SIGN * w, y0 + h / 2, t)}"/>`;
  if (negative) lit += minus;
  else if (ghost) dim += minus;
  cs.forEach((cell, i) => {
    const x = cell0 + i * w * (1 + gapR);
    const segs = digitSegments(x, y0, w, h, t);
    const on = SEGMENTS[cell.ch] ?? '';
    for (const k of 'abcdefg') {
      const poly = `<polygon points="${segs[k]}"/>`;
      if (on.includes(k)) lit += poly;
      else if (ghost) dim += poly;
    }
    if (i === cs.length - 1) return; // no point after the last cell
    const dp = `<circle cx="${f2(x + w + (gapR * w) / 2)}" cy="${f2(y0 + h - t / 2)}" r="${f2(t * 0.62)}"/>`;
    if (cell.dp) lit += dp;
    else if (ghost) dim += dp;
  });
  const base = y0 + h;
  const slant = `translate(${f2(base * 0.08)} 0) skewX(-4.6)`;
  return (
    `<g transform="${slant}" stroke="none">` +
    (dim ? `<g fill="${ghost}">${dim}</g>` : '') +
    (lit ? `<g fill="${color}">${lit}</g>` : '') +
    '</g>'
  );
}

/** Text in the product's display font (fixed colour, never themed). */
export function text(x: number, y: number, s: string, size: number, fill: string, anchor: 'start' | 'middle' | 'end', bold = false): string {
  const esc = s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
  return (
    `<text x="${f2(x)}" y="${f2(y)}" font-size="${f2(size)}" font-family="${DISPLAY_FONT}" text-anchor="${anchor}" ` +
    `fill="${fill}" stroke="none"${bold ? ' font-weight="bold"' : ''}>${esc}</text>`
  );
}

/** Keep text readable on a mirrored instance: flip it back about its own centre line. */
export const unmirror = (markup: string, cx: number, mirrored: boolean) =>
  mirrored ? `<g transform="matrix(-1 0 0 1 ${f2(2 * cx)} 0)">${markup}</g>` : markup;

const MEGO_RED = '#ff3131';
const MEGO_GHOST = '#45302f';
const LCD_INK = '#1d1d1d';
const FG_VALUE = '#9d6a05';

/**
 * MEGO's number reads along the screen's long side: a landscape screen (the current artwork) shows
 * it horizontally; a portrait screen turns it 90° counter-clockwise (bottom to top), laid out in
 * the turned frame and rotated about the centre.
 */
function megoDisplay(c: ComponentInstance, d: Rect): string {
  const v = formatVoltage(componentConfig(c).outputVoltage) ?? '---';
  const cx = d.x + d.w / 2;
  const cy = d.y + d.h / 2;
  const landscape = d.w >= d.h;
  // Along the long side 84 %, across it 64 %.
  const w = (landscape ? d.w : d.h) * 0.84;
  const h = (landscape ? d.h : d.w) * 0.64;
  const box = { x: cx - w / 2, y: cy - h / 2, w, h };
  const seg = sevenSegment(v, box, MEGO_RED, MEGO_GHOST, 2.1);
  const digits = landscape ? seg : `<g transform="rotate(-90 ${f2(cx)} ${f2(cy)})">${seg}</g>`;
  return unmirror(digits, cx, c.mirror);
}

/** VEGO screen ink (the colour of the texts printed on its screen). */
export const VEGO_INK = '#544f4d';
/** Unlit LCD segments behind a VEGO reading. */
export const VEGO_GHOST = 'rgba(84,79,77,0.07)';
/** What the VEGO LCD shows when no reading is set: idle dashes, in a lighter ink. */
export const VEGO_IDLE = '----';
export const VEGO_IDLE_INK = '#b5b2b0';

/**
 * VEGO: the unit (= the measurement mode) where the artwork prints it, always shown, and the
 * optional reading as right-aligned seven-segment digits (symbol fields `unit` / `reading`:
 * baseline-centred; the reading box is maxWidth wide and size tall). Symbols without these fields
 * use the earlier layout (mode alone large and centred, or reading followed by the unit).
 */
function vegoDisplay(c: ComponentInstance, sym: SymbolDef): string {
  const d = sym.instrument!.display;
  const f = sym.instrument!.fields;
  const cfg = componentConfig(c);
  const mode = cfg.measurementMode;
  // The reading as the four-digit LCD shows it (Ω: with its k / M prefix); null = none shown.
  const shown = cfg.showReading ? vegoReading(cfg.displayReading, mode) : null;
  const prefix = shown && shown !== 'over' ? shown.prefix : '';
  if (f?.unit && f.reading) {
    const u = f.unit;
    const size = Math.min(u.size, u.maxWidth / ([...mode].length * 0.66));
    // The unit stays where the artwork prints it (lower right); a k / M prefix goes on its left,
    // in the same type, size and baseline (kΩ, MΩ).
    let unit = text(u.x, u.y, mode, size, VEGO_INK, 'middle', true);
    if (prefix) unit += text(u.x - [...mode].length * size * 0.38 - size * 0.06, u.y, prefix, size, VEGO_INK, 'end', true);
    let out = unmirror(unit, u.x, c.mirror);
    const r = f.reading;
    const box = { x: r.x - r.maxWidth / 2, y: r.y - r.size, w: r.maxWidth, h: r.size };
    // A reading: lit digits over faint unlit segments, like the meter's LCD. No reading: the
    // meter's idle dashes in a lighter ink, so the unit and the selector still read as a mode.
    out += shown
      ? unmirror(lcdDigits(shown, box, VEGO_INK, VEGO_GHOST), r.x, c.mirror)
      : unmirror(lcdDigits(VEGO_IDLE, box, VEGO_IDLE_INK), r.x, c.mirror);
    return out;
  }
  const reading = !shown ? '' : shown === 'over' ? 'OL' : `${shown.negative ? '-' : ''}${shown.digits}`;
  const unitText = prefix + mode;
  let s: string;
  if (!reading) {
    // Mode only: large and centred.
    const size = d.h * 0.56;
    s = text(d.x + d.w / 2, d.y + d.h / 2 + size * 0.36, unitText, size, LCD_INK, 'middle', true);
  } else {
    // Reading (seven-segment, right-aligned like a meter) followed by the unit (= the mode).
    const unitSize = d.h * 0.32;
    const right = d.x + d.w * 0.95;
    const unitW = unitText.length * unitSize * 0.7;
    const top = d.y + d.h * 0.18;
    const h = d.h * 0.64;
    const box = { x: d.x + d.w * 0.05, y: top, w: right - unitW - d.w * 0.05 - (d.x + d.w * 0.05), h };
    s = sevenSegment(reading, box, LCD_INK, undefined, 1.9, 'end') + text(right, top + h, unitText, unitSize, LCD_INK, 'end', true);
  }
  return unmirror(s, d.x + d.w / 2, c.mirror);
}

/** Estimated width of a MEGO Dual display string in em (bold sans-serif, rounded up). */
export const dualTextEm = (s: string) => [...s].reduce((w, ch) => w + (ch === '.' || ch === ' ' ? 0.3 : 0.6), 0);

/** MEGO Dual text colours: bright red / blue that stay legible on the slate screen. */
export const DUAL_POSITIVE_COLOR = '#ff5c5c';
export const DUAL_NEGATIVE_COLOR = '#5aa9ff';

/**
 * MEGO Dual: the screen is split in two halves, the positive voltage on the left ("+ 4.5", red)
 * and the negative one on the right ("− 4.5", blue). Horizontal text, fitted inside each half.
 * While simulating, a channel switched off shows a dark half (`shown`).
 */
export function megoDualDisplay(c: ComponentInstance, d: Rect, shown: { positive: boolean; negative: boolean } = { positive: true, negative: true }): string {
  const cfg = componentConfig(c);
  const half = d.w / 2;
  const side = (s: string, x0: number, fill: string) => {
    // Keep 12 % margins on each side of the half (generous bold sans-serif glyph widths).
    const size = Math.min(d.h * 0.42, (half * 0.76) / dualTextEm(s));
    const cx = x0 + half / 2;
    return unmirror(text(cx, d.y + d.h / 2 + size * 0.36, s, size, fill, 'middle', true), cx, c.mirror);
  };
  return (
    (shown.positive ? side(dualDisplayText(cfg.positiveVoltage, 'positive'), d.x, DUAL_POSITIVE_COLOR) : '') +
    (shown.negative ? side(dualDisplayText(cfg.negativeVoltage, 'negative'), d.x + half, DUAL_NEGATIVE_COLOR) : '')
  );
}

function fieldText(f: InstrumentField | undefined, value: string, mirrored: boolean): string {
  if (!f || !value) return '';
  const size = Math.min(f.size, f.maxWidth / (value.length * 0.56));
  return unmirror(text(f.x, f.y, value, size, FG_VALUE, 'middle'), f.x, mirrored);
}

/**
 * Zoolark's waveform selector (V2) for a waveform other than the artwork's (triangle): the icon row
 * redrawn with the highlight behind the chosen icon. Positions are read from Zoolark_FG.svg in
 * the display's coordinates (the official screen artwork is never edited).
 */
export function zoolarkWaveSelector(d: Rect, wave: 'triangle' | 'square' | 'sine'): string {
  // Artwork pixels (screen 291…1136 × 540…1384 in a 1932 px render) → display coordinates.
  const k = d.w / 845;
  const X = (px: number) => f2(d.x + (px - 291) * k);
  const Y = (py: number) => f2(d.y + (py - 540) * k);
  const L = (px: number) => f2(px * k);
  const box = { triangle: 376, square: 619, sine: 869 }[wave];
  const icon = (pts: [number, number][]) => `M${pts.map(([x, y]) => `${X(x)} ${Y(y)}`).join('L')}`;
  const sine = `M${X(895)} ${Y(745)}C${X(910)} ${Y(700)} ${X(920)} ${Y(676)} ${X(931)} ${Y(676)}C${X(950)} ${Y(676)} ${X(985)} ${Y(820)} ${X(1005)} ${Y(820)}C${X(1018)} ${Y(820)} ${X(1030)} ${Y(790)} ${X(1044)} ${Y(742)}`;
  return (
    `<g data-zoolark-wave="${wave}">` +
    `<rect x="${X(330)}" y="${Y(650)}" width="${L(765)}" height="${L(200)}" fill="#262626"/>` +
    `<rect x="${X(box)}" y="${Y(664)}" width="${L(202)}" height="${L(170)}" rx="${L(25)}" fill="#d9d9d9"/>` +
    `<path d="${icon([[399, 749], [436, 681], [511, 818], [548, 746]])}${icon([[643, 746], [643, 675], [721, 675], [721, 818], [798, 818], [798, 743]])}${sine}" fill="none" stroke="${FG_VALUE}" stroke-width="${L(7)}"/>` +
    '</g>'
  );
}

function zoolarkDisplay(c: ComponentInstance, sym: SymbolDef): string {
  const cfg = componentConfig(c);
  if (cfg.instrumentMode !== 'function-generator') return '';
  const fl = sym.instrument?.fields ?? {};
  const sel = cfg.waveform !== 'triangle' && sym.instrument ? zoolarkWaveSelector(sym.instrument.display, cfg.waveform) : '';
  // The frequency unit is part of the page layout: always shown. The numbers only on request.
  let s = fieldText(fl.frequencyUnit, cfg.frequencyUnit, c.mirror);
  if (cfg.showValues) {
    s += fieldText(fl.amplitude, cfg.amplitude.trim(), c.mirror);
    s += fieldText(fl.frequency, cfg.frequency.trim(), c.mirror);
    s += fieldText(fl.dcOffset, cfg.dcOffset.trim(), c.mirror);
  }
  return sel + s;
}

/** Display content for an instrument instance (empty for other symbols). */
export function instrumentDisplay(c: ComponentInstance, sym: SymbolDef): string {
  const inst = sym.instrument;
  if (!inst) return '';
  switch (inst.type) {
    case 'mego':
      return megoDisplay(c, inst.display);
    case 'vego':
      return vegoDisplay(c, sym);
    case 'zoolark':
      return zoolarkDisplay(c, sym);
    case 'mego-dual':
      return megoDualDisplay(c, inst.display);
    case 'board':
    case 'module':
      return '';
  }
}
