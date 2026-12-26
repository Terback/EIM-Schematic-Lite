// Seven-segment display, common cathode (V2.2.0). Two representations with the same pin numbers
// (the physical display's): a schematic symbol (Displays) and a physical 0.56" display for the
// breadboard (Breadboard Library). Pinout and size from the Kingbright SC56-11EWA datasheet:
// a 7, b 6, c 4, d 2, e 1, f 9, g 10, DP 5, common cathode 3 and 8; pins 1–5 along the bottom
// (left → right), 10–6 along the top; 2.54 mm pitch, rows 15.24 mm apart; body 12.7 × 19.05 mm.
// Original artwork. Simulation: model 'seg7' (one LED junction per segment, catalog.ts); the lit
// segments are drawn by the simulation overlay from `seg7Segments` (never in the document).

import type { PinDef, SimBinding, SymbolDef, SymbolText } from '../../types';
import { line, rect } from '../../symbols/draw';

/** Segment → pin number (both representations). */
export const SEG7_PINS: Record<string, string> = { a: '7', b: '6', c: '4', d: '2', e: '1', f: '9', g: '10', dp: '5' };
export const SEG7_SCHEMATIC_ID = 'seg7_cc';
export const SEG7_PART_ID = 'bb-seg7-cc';

const n = (v: number) => String(Math.round(v * 100) / 100);

/**
 * Segment outlines of a digit whose box is (x, y, w, h), stroke thickness t: hexagonal bars,
 * a … g, plus the decimal point at the lower right. Paths in local coordinates.
 */
function digit(x: number, y: number, w: number, h: number, t: number): Record<string, string> {
  const hb = (cx: number, cy: number, len: number) => {
    const a = len / 2;
    const s = t / 2;
    return `M${n(cx - a)} ${n(cy)}L${n(cx - a + s)} ${n(cy - s)}H${n(cx + a - s)}L${n(cx + a)} ${n(cy)}L${n(cx + a - s)} ${n(cy + s)}H${n(cx - a + s)}Z`;
  };
  const vb = (cx: number, cy: number, len: number) => {
    const a = len / 2;
    const s = t / 2;
    return `M${n(cx)} ${n(cy - a)}L${n(cx + s)} ${n(cy - a + s)}V${n(cy + a - s)}L${n(cx)} ${n(cy + a)}L${n(cx - s)} ${n(cy + a - s)}V${n(cy - a + s)}Z`;
  };
  const g = 0.8; // gap between neighbouring segments
  const top = y + t / 2;
  const mid = y + h / 2;
  const bot = y + h - t / 2;
  const left = x + t / 2;
  const right = x + w - t / 2;
  const hl = w - t - 2 * g;
  const vl = h / 2 - t / 2 - 2 * g;
  const r = t * 0.55;
  return {
    a: hb(x + w / 2, top, hl),
    b: vb(right, (top + mid) / 2, vl),
    c: vb(right, (mid + bot) / 2, vl),
    d: hb(x + w / 2, bot, hl),
    e: vb(left, (mid + bot) / 2, vl),
    f: vb(left, (top + mid) / 2, vl),
    g: hb(x + w / 2, mid, hl),
    dp: `M${n(x + w + t + r)} ${n(bot)}a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0Z`,
  };
}

const SCHEMATIC_DIGIT = digit(-4, -38, 22, 56, 4);
const PART_DIGIT = digit(10, -52, 19, 41, 3.4);

/** Segment outlines (local coordinates) of a seven-segment symbol id, or null. */
export function seg7Segments(symbolId: string): Record<string, string> | null {
  const id = symbolId.replace(/--earlier(-\d+)?$/, '');
  if (id === SEG7_SCHEMATIC_ID) return SCHEMATIC_DIGIT;
  if (id === SEG7_PART_ID) return PART_DIGIT;
  return null;
}

const segPaths = (d: Record<string, string>, attrs: string) => Object.values(d).map((p) => `<path d="${p}" ${attrs}/>`).join('');

const num = (x: number, y: number, text: string, anchor: SymbolText['anchor']): SymbolText => ({ x, y, text, size: 7, anchor, role: 'pin-number' });
const nm = (x: number, y: number, text: string, anchor: SymbolText['anchor']): SymbolText => ({ x, y, text, size: 6.5, anchor, role: 'pin-name' });

/** Schematic symbol: segment pins on the left, common cathode at the bottom, the digit inside. */
export function seg7Schematic(): SymbolDef {
  const order = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'];
  const pins: PinDef[] = [];
  const texts: SymbolText[] = [];
  let body = rect(-30, -50, 60, 100);
  order.forEach((sg, k) => {
    const y = -40 + 10 * k;
    body += line(-50, y, -30, y);
    pins.push({ id: SEG7_PINS[sg], x: -50, y, name: `Segment ${sg === 'dp' ? 'DP' : sg}` });
    texts.push(num(-42, y - 4, SEG7_PINS[sg], 'middle'), nm(-27, y, sg === 'dp' ? 'DP' : sg, 'start'));
  });
  body += line(10, 50, 10, 70);
  pins.push({ id: '3', x: 10, y: 70, name: 'Common cathode' });
  texts.push(num(14, 62, '3', 'start'), nm(10, 44, 'K', 'middle'));
  body += segPaths(SCHEMATIC_DIGIT, 'stroke-width="0.8"');
  return {
    id: SEG7_SCHEMATIC_ID,
    name: '7-Segment Display (common cathode)',
    category: 'Displays',
    refPrefix: 'DS',
    defaultValue: 'SC56-11EWA',
    kind: 'builtin',
    description: 'Single-digit seven-segment LED display, common cathode (pin numbers of a 0.56″ display such as the Kingbright SC56-11EWA: a 7, b 6, c 4, d 2, e 1, f 9, g 10, DP 5, cathode 3 / 8). Each segment is an LED (red, about 1.9 V at 10 mA): drive every segment through its own resistor and connect the cathode to GND. The physical display is in the Breadboard Library.',
    body,
    pins,
    texts,
    bounds: { x: -50, y: -50, w: 80, h: 120 },
    refPos: { x: 34, y: -44 },
    valuePos: { x: 34, y: 44 },
    keywords: ['7-segment', 'seven segment', '7 segment', 'display', 'led display', 'digit', 'common cathode', 'numeric display', 'sc56-11'],
  };
}

/** Physical 0.56″ display body (top view): pins hidden under the body, digit and decimal point. */
export function seg7PartBody(): string {
  const legs: string[] = [];
  for (let k = 0; k < 5; k++) {
    for (const y of [0, -60]) legs.push(`<circle cx="${k * 10}" cy="${y}" r="0.9" fill="#3a3a3a" stroke="none"/>`);
  }
  return (
    legs.join('') +
    `<rect x="-5" y="-67.5" width="50" height="75" rx="1.5" fill="#f4f4f2" stroke="#9a9a96" stroke-width="0.6"/>` +
    `<rect x="-1.5" y="-64" width="43" height="68" rx="1" fill="#1f1f22" stroke="none"/>` +
    segPaths(PART_DIGIT, 'fill="#3b2a2a" stroke="none"') +
    `<text x="20" y="1.5" font-size="3.2" text-anchor="middle" fill="#8b8b90" font-family="system-ui, sans-serif">7-SEG CC</text>`
  );
}

/** Pins of the physical display (pin 1 bottom left, pin 10 top left). */
export function seg7PartPins(): PinDef[] {
  const name: Record<string, string> = { '3': 'Common cathode', '8': 'Common cathode' };
  for (const [sg, p] of Object.entries(SEG7_PINS)) name[p] = `Segment ${sg === 'dp' ? 'DP' : sg}`;
  const pins: PinDef[] = [];
  for (let k = 0; k < 5; k++) pins.push({ id: String(k + 1), x: k * 10, y: 0, name: name[String(k + 1)] });
  for (let k = 0; k < 5; k++) pins.push({ id: String(10 - k), x: k * 10, y: -60, name: name[String(10 - k)] });
  return pins;
}

/** Simulation bindings: the schematic symbol has one cathode pin, the physical display two. */
export const SEG7_BINDING: SimBinding = { model: 'seg7', pins: { ...SEG7_PINS, k: '3' } };
export const SEG7_PART_BINDING: SimBinding = { model: 'seg7', pins: { ...SEG7_PINS, k: '3', k2: '8' } };
