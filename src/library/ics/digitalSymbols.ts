// Schematic representations of the digital ICs (digital.ts, V2.2.0):
//   A. schematic symbol: a conventional rectangle grouped by function (inputs left, outputs
//      right, VDD top, VSS bottom; clock inputs marked ▷, active-low inputs with a bubble); the
//      CD4093B as four Schmitt NAND gates in one outline.
//   B. functional block: the package in physical pin order (1 … n/2 down the left, n … n/2 + 1 down
//      the right, notch on top), white fill, pin numbers outside, names inside and a sketch of the
//      internal function in the middle: the view used to wire a breadboard.
// The DIP packages (C) are the Generic DIP artwork (src/library/breadboard/parts.ts, `icPackage`).
// Pin ids are package pin numbers in every representation (Properties → Representation keeps wires).

import type { PinDef, SymbolDef, SymbolText } from '../../types';
import { circle, line, poly, rect } from '../../symbols/draw';
import { BLOCK_FILL } from '../custom/icGenerator';
import { icSymbolIds, packageBinding, type IcDevice } from './devices';
import { DIGITAL_CATEGORY, DIGITAL_DEVICES } from './digital';

const num = (x: number, y: number, text: string, anchor: SymbolText['anchor']): SymbolText => ({ x, y, text, size: 7, anchor, role: 'pin-number' });
const name = (x: number, y: number, text: string, anchor: SymbolText['anchor'], size = 6.5): SymbolText => ({ x, y, text, size, anchor, role: 'pin-name' });
const label = (x: number, y: number, text: string, size: number, anchor: SymbolText['anchor'] = 'middle'): SymbolText => ({ x, y, text, size, anchor });

type Side = 'left' | 'right' | 'top' | 'bottom';
interface RectPin { id: string; side: Side; at: number; clock?: boolean; low?: boolean }

/** A. Rectangle symbol: pins 20 long, numbers outside, names inside (clock ▷, active-low bubble). */
function rectSymbol(d: IcDevice, w: number, h: number, list: RectPin[], extra = '', texts: SymbolText[] = []): SymbolDef {
  let body = rect(-w, -h, 2 * w, 2 * h);
  const pins: PinDef[] = [];
  const out: SymbolText[] = [];
  for (const p of list) {
    const nm = d.blockNames[p.id];
    const bubble = p.low ? 3 : 0;
    if (p.side === 'left') {
      body += line(-w - 20, p.at, -w - 2 * bubble, p.at);
      if (p.low) body += circle(-w - bubble, p.at, bubble);
      if (p.clock) body += poly([[-w, p.at - 4], [-w + 6, p.at], [-w, p.at + 4]]);
      pins.push({ id: p.id, x: -w - 20, y: p.at, name: d.pins[p.id] });
      out.push(num(-w - 12, p.at - 4, p.id, 'middle'), name(-w + (p.clock ? 9 : 3), p.at, nm, 'start'));
    } else if (p.side === 'right') {
      body += line(w + 2 * bubble, p.at, w + 20, p.at);
      if (p.low) body += circle(w + bubble, p.at, bubble);
      pins.push({ id: p.id, x: w + 20, y: p.at, name: d.pins[p.id] });
      out.push(num(w + 12, p.at - 4, p.id, 'middle'), name(w - 3, p.at, nm, 'end'));
    } else if (p.side === 'top') {
      body += line(p.at, -h - 20, p.at, -h);
      pins.push({ id: p.id, x: p.at, y: -h - 20, name: d.pins[p.id] });
      out.push(num(p.at + 4, -h - 12, p.id, 'start'), name(p.at, -h + 7, nm, 'middle'));
    } else {
      body += line(p.at, h, p.at, h + 20);
      pins.push({ id: p.id, x: p.at, y: h + 20, name: d.pins[p.id] });
      out.push(num(p.at + 4, h + 12, p.id, 'start'), name(p.at, h - 7, nm, 'middle'));
    }
  }
  return {
    id: icSymbolIds(d).symbol!,
    name: d.title,
    category: DIGITAL_CATEGORY,
    refPrefix: 'U',
    defaultValue: d.part,
    kind: 'builtin',
    description: `${d.title} (${d.part}), schematic symbol with the physical pin numbers. Choose the functional block or the DIP-${d.dip} package in Properties (same pins and simulation). ${d.summary}`,
    body: body + extra,
    pins,
    texts: [...out, ...texts],
    bounds: { x: -w - 20, y: -h - 20, w: 2 * w + 40, h: 2 * h + 40 },
    refPos: { x: w + 4, y: -h - 10 },
    valuePos: { x: w + 4, y: h + 10 },
    keywords: [...d.keywords, 'schematic'],
    sim: packageBinding(d),
  };
}

const L = (id: string, at: number, o: Partial<RectPin> = {}): RectPin => ({ id, side: 'left', at, ...o });
const R = (id: string, at: number, o: Partial<RectPin> = {}): RectPin => ({ id, side: 'right', at, ...o });
const T = (id: string, at = 0): RectPin => ({ id, side: 'top', at });
const B = (id: string, at = 0): RectPin => ({ id, side: 'bottom', at });

function cd4017Symbol(d: IcDevice): SymbolDef {
  const q = ['3', '2', '4', '7', '10', '1', '5', '6', '9', '11'];
  return rectSymbol(d, 40, 60, [
    L('14', -30, { clock: true }), L('13', -10), L('15', 10),
    ...q.map((id, k) => R(id, -50 + 10 * k)), R('12', 50),
    T('16'), B('8'),
  ], '', [label(-14, 34, 'CD4017B', 7)]);
}

function cd4026Symbol(d: IcDevice): SymbolDef {
  const seg = ['10', '12', '13', '9', '11', '6', '7'];
  return rectSymbol(d, 40, 60, [
    L('1', -30, { clock: true }), L('2', -10), L('15', 10), L('3', 30),
    ...seg.map((id, k) => R(id, -50 + 10 * k)), R('4', 30), R('5', 40), R('14', 50),
    T('16'), B('8'),
  ], '', [label(-12, 42, 'CD4026B', 7)]);
}

function cd4013Symbol(d: IcDevice): SymbolDef {
  return rectSymbol(d, 40, 80, [
    L('6', -70), L('5', -50), L('3', -30, { clock: true }), L('4', -10),
    R('1', -60), R('2', -20),
    L('8', 10), L('9', 30), L('11', 50, { clock: true }), L('10', 70),
    R('13', 20), R('12', 60),
    T('14'), B('7'),
  ], line(-40, 0, 40, 0), [label(8, -40, 'FF1', 7), label(8, 40, 'FF2', 7)]);
}

function hc595Symbol(d: IcDevice): SymbolDef {
  const q = ['15', '1', '2', '3', '4', '5', '6', '7'];
  return rectSymbol(d, 40, 60, [
    L('14', -40), L('11', -20, { clock: true }), L('12', 0, { clock: true }), L('10', 20, { low: true }), L('13', 40, { low: true }),
    ...q.map((id, k) => R(id, -50 + 10 * k)), R('9', 40),
    T('16'), B('8'),
  ], '', [label(0, 30, '74HC595', 7)]);
}

/** A. CD4093B: four Schmitt NAND gates (gates A–D) in one outline, VDD top, VSS bottom. */
function cd4093Symbol(d: IcDevice): SymbolDef {
  const gates = [['1', '2', '3'], ['5', '6', '4'], ['8', '9', '10'], ['12', '13', '11']];
  let body = '';
  const pins: PinDef[] = [];
  const texts: SymbolText[] = [];
  gates.forEach(([a, b, y], k) => {
    const cy = -60 + 40 * k;
    // NAND: flat back at x = −16, arc to x = 10 (radius 14), bubble, output.
    body += `<path d="M-16 ${cy - 14}H-4A14 14 0 0 1 -4 ${cy + 14}H-16Z"/>` + circle(13, cy, 3);
    // Schmitt (hysteresis) mark inside the gate.
    body += `<path d="M-12 ${cy + 4}H-5V${cy - 4}H0M-9 ${cy + 4}V${cy - 4}H-2" stroke-width="0.9"/>`;
    body += line(-40, cy - 10, -16, cy - 10) + line(-40, cy + 10, -16, cy + 10) + line(16, cy, 40, cy);
    pins.push({ id: a, x: -40, y: cy - 10, name: d.pins[a] }, { id: b, x: -40, y: cy + 10, name: d.pins[b] }, { id: y, x: 40, y: cy, name: d.pins[y] });
    texts.push(num(-32, cy - 14, a, 'middle'), num(-32, cy + 6, b, 'middle'), num(32, cy - 4, y, 'middle'), label(-10, cy + 22, 'ABCD'[k], 6));
  });
  // Outline (one package) and the supply pins.
  body += `<rect x="-26" y="-80" width="52" height="160" rx="3" stroke-dasharray="3 2" stroke-width="0.8"/>` + line(0, -100, 0, -80) + line(0, 80, 0, 100);
  pins.push({ id: '14', x: 0, y: -100, name: d.pins['14'] }, { id: '7', x: 0, y: 100, name: d.pins['7'] });
  texts.push(num(4, -92, '14', 'start'), name(4, -74, 'VDD', 'start'), num(4, 92, '7', 'start'), name(4, 74, 'VSS', 'start'));
  return {
    id: icSymbolIds(d).symbol!,
    name: d.title,
    category: DIGITAL_CATEGORY,
    refPrefix: 'U',
    defaultValue: d.part,
    kind: 'builtin',
    description: `${d.title} (${d.part}): gates A (pins 1, 2 → 3), B (5, 6 → 4), C (8, 9 → 10), D (12, 13 → 11), VDD 14, VSS 7. Gates whose pins are all unconnected are treated as unused. Choose the functional block or the DIP-14 package in Properties. ${d.summary}`,
    body,
    pins,
    texts,
    bounds: { x: -40, y: -100, w: 80, h: 200 },
    refPos: { x: 30, y: -88 },
    valuePos: { x: 30, y: 88 },
    keywords: [...d.keywords, 'schematic'],
    sim: packageBinding(d),
  };
}

/** B. Functional block in physical pin order with a sketch of the internal function. */
function dipBlock(d: IcDevice, sketch: string, sketchTexts: SymbolText[], what: string): SymbolDef {
  const n = d.dip!;
  const half = n / 2;
  const w = 50;
  const h = half * 10;
  let body = rect(-w, -h, 2 * w, 2 * h).replace('<rect ', `<rect fill="${BLOCK_FILL}" `) + `<path d="M-7 ${-h}A7 7 0 0 0 7 ${-h}"/>`;
  const pins: PinDef[] = [];
  const texts: SymbolText[] = [];
  for (let k = 0; k < half; k++) {
    const y = -h + 10 + 20 * k;
    const l = String(k + 1);
    const r = String(n - k);
    body += line(-w - 20, y, -w, y) + line(w, y, w + 20, y);
    pins.push({ id: l, x: -w - 20, y, name: d.pins[l] }, { id: r, x: w + 20, y, name: d.pins[r] });
    texts.push(num(-w - 10, y - 4, l, 'middle'), name(-w + 3, y, d.blockNames[l], 'start'), num(w + 10, y - 4, r, 'middle'), name(w - 3, y, d.blockNames[r], 'end'));
  }
  return {
    id: icSymbolIds(d).block,
    name: `${d.title} (functional block)`,
    category: DIGITAL_CATEGORY,
    refPrefix: 'U',
    defaultValue: d.part,
    kind: 'builtin',
    description: `${d.title}, functional block in physical pin order (pin 1 top left, as the DIP-${n} seen from above): ${what}. Same pins and model as the symbol and the package. ${d.summary}`,
    body: body + sketch,
    pins,
    texts: [...texts, label(0, -h - 8, d.part, 8), ...sketchTexts],
    bounds: { x: -w - 20, y: -h - 14, w: 2 * w + 40, h: 2 * h + 14 },
    refPos: { x: -w - 6, y: -h - 8 },
    valuePos: { x: -w + 10, y: h + 10 },
    hideValue: true,
    keywords: [...d.keywords, 'block', 'functional block', 'block diagram', 'pinout'],
    sim: packageBinding(d),
  };
}

/** Small boxes with labels (internal function sketches). */
const box = (x: number, y: number, bw: number, bh: number) => rect(x, y, bw, bh);

function cd4017Block(d: IcDevice): SymbolDef {
  // Counter → decoder; ten output ticks.
  const s = box(-18, -48, 36, 26) + box(-18, -6, 36, 40) + line(0, -22, 0, -6) + poly([[-2.5, -10], [0, -6], [2.5, -10]], true, true);
  return dipBlock(d, s, [label(0, -38, 'COUNTER', 5.5), label(0, -30, '÷ 10', 5.5), label(0, 6, 'DECODER', 5.5), label(0, 14, '1 of 10', 5.5), label(0, 24, 'Q0 … Q9', 5.5)], 'a divide-by-10 Johnson counter and a 1-of-10 decoder');
}

function cd4026Block(d: IcDevice): SymbolDef {
  // Counter → 7-segment decoder → a small digit.
  const seg = '<path d="M-6 8H6M7 9V19M7 21V31M6 32H-6M-7 21V31M-7 9V19M-6 20H6" stroke-width="2.2" stroke-linecap="round"/>';
  const s = box(-18, -52, 36, 22) + box(-18, -24, 36, 22) + line(0, -30, 0, -24) + seg;
  return dipBlock(d, s, [label(0, -45, 'COUNTER', 5.5), label(0, -37, '÷ 10', 5.5), label(0, -17, '7-SEGMENT', 5.5), label(0, -9, 'DECODER', 5.5)], 'a decade counter and a seven-segment decoder');
}

function cd4013Block(d: IcDevice): SymbolDef {
  const ff = (y: number) => box(-16, y, 32, 26) + poly([[-16, y + 17], [-11, y + 20], [-16, y + 23]]);
  return dipBlock(d, ff(-40) + ff(8), [
    label(-12, -32, 'D', 5.5, 'start'), label(12, -32, 'Q', 5.5, 'end'), label(12, -20, 'Q̄', 5.5, 'end'), label(0, -46, 'FF1', 6),
    label(-12, 16, 'D', 5.5, 'start'), label(12, 16, 'Q', 5.5, 'end'), label(12, 28, 'Q̄', 5.5, 'end'), label(0, 44, 'FF2', 6),
  ], 'two D flip-flops (FF1 on pins 1–6, FF2 on pins 8–13)');
}

function cd4093Block(d: IcDevice): SymbolDef {
  const gate = (cy: number) => `<path d="M-12 ${cy - 7}H-4A7 7 0 0 1 -4 ${cy + 7}H-12Z"/>` + circle(5.5, cy, 2.2) + `<path d="M-10 ${cy + 2}H-6V${cy - 2}H-3M-8.5 ${cy + 2}V${cy - 2}H-4.5" stroke-width="0.7"/>`;
  return dipBlock(d, gate(-36) + gate(-12) + gate(12) + gate(36), [label(-16, -36, 'A', 5.5, 'end'), label(-16, -12, 'B', 5.5, 'end'), label(-16, 12, 'D', 5.5, 'end'), label(-16, 36, 'C', 5.5, 'end')], 'four Schmitt NAND gates (A 1, 2 → 3; B 5, 6 → 4; C 8, 9 → 10; D 12, 13 → 11)');
}

function hc595Block(d: IcDevice): SymbolDef {
  // Shift register cells → storage register cells.
  let s = '';
  for (let k = 0; k < 8; k++) s += box(-20, -50 + 9 * k, 14, 8) + box(6, -50 + 9 * k, 14, 8) + line(-6, -46 + 9 * k, 6, -46 + 9 * k);
  return dipBlock(d, s, [label(-13, 30, 'SHIFT', 5), label(13, 30, 'STORE', 5), label(0, 40, '8 bits', 5.5)], 'an 8-bit shift register feeding an 8-bit storage register');
}

const by = (key: string) => DIGITAL_DEVICES.find((x) => x.key === key)!;

/** Schematic symbols (A), listed. */
export const DIGITAL_SYMBOLS: SymbolDef[] = [cd4017Symbol(by('cd4017')), cd4026Symbol(by('cd4026')), cd4013Symbol(by('cd4013')), cd4093Symbol(by('cd4093')), hc595Symbol(by('hc595'))];
/** Functional blocks (B), listed. */
export const DIGITAL_BLOCKS: SymbolDef[] = [cd4017Block(by('cd4017')), cd4026Block(by('cd4026')), cd4013Block(by('cd4013')), cd4093Block(by('cd4093')), hc595Block(by('hc595'))];

/** Listed in the Standard Library, in order: per device its schematic symbol, then its block. */
export const DIGITAL_LISTED_SYMBOLS: SymbolDef[] = DIGITAL_DEVICES.flatMap((d) => {
  const ids = icSymbolIds(d);
  return [DIGITAL_SYMBOLS.find((s) => s.id === ids.symbol)!, DIGITAL_BLOCKS.find((s) => s.id === ids.block)!];
});
