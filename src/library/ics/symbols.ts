// Schematic representations of the dedicated ICs (devices.ts): A. standard symbols (dual op-amp
// units, comparator) and B. functional blocks. The DIP-8 packages (C) are drawn with the Generic
// DIP artwork in src/library/breadboard/parts.ts (`icPackage`). Pin ids are package pin numbers.

import type { PinDef, SymbolDef, SymbolText } from '../../types';
import { arrowHead, circle, line, minus, plus, poly, rect } from '../../symbols/draw';
import { BLOCK_FILL } from '../custom/icGenerator';
import { DUAL_UNIT_PINS, IC_DEVICES, IC_UNITS, icSymbolIds, packageBinding, unitBinding, type IcDevice, type IcUnit } from './devices';

const CATEGORY = 'Integrated Circuits';
const num = (x: number, y: number, text: string, anchor: SymbolText['anchor']): SymbolText => ({ x, y, text, size: 7, anchor, role: 'pin-number' });
const name = (x: number, y: number, text: string, anchor: SymbolText['anchor'], size = 6.5): SymbolText => ({ x, y, text, size, anchor, role: 'pin-name' });
const label = (x: number, y: number, text: string, size: number, anchor: SymbolText['anchor'] = 'middle'): SymbolText => ({ x, y, text, size, anchor });

/** A. One amplifier of a dual op-amp (the conventional triangle with its supply pins). */
function dualUnit(d: IcDevice, u: IcUnit): SymbolDef {
  const p = DUAL_UNIT_PINS[u];
  const pins: PinDef[] = [
    { id: p.inn, x: -40, y: -10, name: d.pins[p.inn] },
    { id: p.inp, x: -40, y: 10, name: d.pins[p.inp] },
    { id: p.out, x: 40, y: 0, name: d.pins[p.out] },
    { id: d.vp, x: 0, y: -30, name: d.pins[d.vp] },
    { id: d.vn, x: 0, y: 30, name: d.pins[d.vn] },
  ];
  const body =
    line(-40, -10, -20, -10) + line(-40, 10, -20, 10) + line(25, 0, 40, 0) +
    poly([[-20, -25], [-20, 25], [25, 0]], true) +
    minus(-14, -10) + plus(-14, 10) +
    line(0, -30, 0, -14) + line(0, 14, 0, 30);
  const ids = icSymbolIds(d).units!;
  return {
    id: ids[u],
    name: `${d.title} (amplifier ${u})`,
    category: CATEGORY,
    refPrefix: 'U',
    defaultValue: d.part,
    kind: 'builtin',
    description: `Amplifier ${u} of a ${d.title} (pins ${p.inp} +, ${p.inn} −, ${p.out} out; supply ${d.vp} ${d.pins[d.vp]}, ${d.vn} ${d.pins[d.vn]}). Choose amplifier A or B, or another representation, in Properties. ${d.summary}`,
    body,
    pins,
    texts: [
      num(-34, -15, p.inn, 'middle'),
      num(-34, 5, p.inp, 'middle'),
      num(34, -5, p.out, 'middle'),
      num(4, -24, d.vp, 'start'),
      num(4, 26, d.vn, 'start'),
      // Amplifier letter inside the triangle (which half of the package this is).
      label(2, 0, u, 7),
    ],
    bounds: { x: -40, y: -30, w: 80, h: 60 },
    // Right of the supply pins and their numbers, clear of the triangle (labels start there).
    refPos: { x: 26, y: -20 },
    valuePos: { x: 26, y: 20 },
    keywords: [...d.keywords, `amplifier ${u.toLowerCase()}`, 'schematic'],
    sim: unitBinding(d, u),
  };
}

/** A. The comparator symbol (LM311): triangle, open-collector mark, all eight pins. */
function comparatorSymbol(d: IcDevice): SymbolDef {
  const b = d.binding.pins;
  const pins: PinDef[] = [
    { id: b.inp, x: -50, y: -10, name: d.pins[b.inp] },
    { id: b.inn, x: -50, y: 10, name: d.pins[b.inn] },
    { id: b.c, x: 50, y: 0, name: d.pins[b.c] },
    { id: b.vp, x: -10, y: -40, name: d.pins[b.vp] },
    { id: b.vn, x: -10, y: 40, name: d.pins[b.vn] },
    { id: b.e, x: 10, y: 40, name: d.pins[b.e] },
    { id: b.bal, x: 10, y: -40, name: d.pins[b.bal] },
    { id: b.strb, x: 20, y: -40, name: d.pins[b.strb] },
  ];
  // Triangle base x = −30 (y ±30), tip (30, 0): the edges are at y = ±(30 − x) / 2.
  const edge = (x: number) => (30 - x) / 2;
  const body =
    poly([[-30, -30], [-30, 30], [30, 0]], true) +
    line(-50, -10, -30, -10) + line(-50, 10, -30, 10) + line(30, 0, 50, 0) +
    plus(-23, -10) + minus(-23, 10) +
    line(-10, -40, -10, -edge(-10)) + line(-10, 40, -10, edge(-10)) +
    line(10, 40, 10, edge(10)) + line(10, -40, 10, -edge(10)) + line(20, -40, 20, -edge(20)) +
    // Open-collector output mark (IEC: a diamond with a bar below).
    poly([[6, 0], [9.5, -3.5], [13, 0], [9.5, 3.5]], true) + line(6, 5.5, 13, 5.5);
  return {
    id: icSymbolIds(d).symbol!,
    name: d.title,
    category: CATEGORY,
    refPrefix: 'U',
    defaultValue: d.part,
    kind: 'builtin',
    description: `${d.title}: + input pin ${b.inp}, − input pin ${b.inn}, open-collector output pin ${b.c} (collector) with emitter pin ${b.e}, supply ${b.vp} V+ / ${b.vn} V−, balance pin ${b.bal}, balance / strobe pin ${b.strb}. ${d.summary}`,
    body,
    pins,
    texts: [
      num(-44, -15, b.inp, 'middle'),
      num(-44, 5, b.inn, 'middle'),
      num(44, -5, b.c, 'middle'),
      num(-13, -34, b.vp, 'end'),
      num(-13, 34, b.vn, 'end'),
      num(13, 34, b.e, 'start'),
      num(7, -34, b.bal, 'end'),
      num(23, -34, b.strb, 'start'),
    ],
    bounds: { x: -50, y: -40, w: 100, h: 80 },
    refPos: { x: 36, y: -22 },
    valuePos: { x: 36, y: 22 },
    keywords: [...d.keywords, 'schematic'],
    sim: packageBinding(d),
  };
}

/** Common block frame: white box with pins on its edges, pin numbers outside, names inside. */
interface BlockPin { id: string; side: 'left' | 'right' | 'top' | 'bottom'; at: number }
function blockFrame(d: IcDevice, half: { w: number; h: number }, pinsAt: BlockPin[]) {
  const { w, h } = half;
  let body = rect(-w, -h, 2 * w, 2 * h).replace('<rect ', `<rect fill="${BLOCK_FILL}" `);
  const pins: PinDef[] = [];
  const texts: SymbolText[] = [];
  for (const p of pinsAt) {
    const nm = d.blockNames[p.id];
    if (p.side === 'left') {
      body += line(-w - 20, p.at, -w, p.at);
      pins.push({ id: p.id, x: -w - 20, y: p.at, name: d.pins[p.id] });
      texts.push(num(-w - 10, p.at - 4, p.id, 'middle'), name(-w + 3, p.at, nm, 'start'));
    } else if (p.side === 'right') {
      body += line(w, p.at, w + 20, p.at);
      pins.push({ id: p.id, x: w + 20, y: p.at, name: d.pins[p.id] });
      texts.push(num(w + 10, p.at - 4, p.id, 'middle'), name(w - 3, p.at, nm, 'end'));
    } else if (p.side === 'top') {
      body += line(p.at, -h - 20, p.at, -h);
      pins.push({ id: p.id, x: p.at, y: -h - 20, name: d.pins[p.id] });
      texts.push(num(p.at + 4, -h - 10, p.id, 'start'), name(p.at, -h + 7, nm, 'middle'));
    } else {
      body += line(p.at, h, p.at, h + 20);
      pins.push({ id: p.id, x: p.at, y: h + 20, name: d.pins[p.id] });
      texts.push(num(p.at + 4, h + 10, p.id, 'start'), name(p.at, h - 7, nm, 'middle'));
    }
  }
  return { body, pins, texts };
}

const blockDef = (d: IcDevice, w: number, h: number, frame: ReturnType<typeof blockFrame>, extra: string, texts: SymbolText[], what: string): SymbolDef => ({
  id: icSymbolIds(d).block,
  name: `${d.title} (functional block)`,
  category: CATEGORY,
  refPrefix: 'U',
  defaultValue: d.part,
  kind: 'builtin',
  description: `${d.title} as an educational functional block: ${what}, with the physical pin numbers. Same pins and simulation as the schematic symbol and the DIP-8 package. ${d.summary}`,
  body: frame.body + extra,
  pins: frame.pins,
  texts: [...frame.texts, ...texts],
  bounds: { x: -w - 20, y: -h - 20, w: 2 * w + 40, h: 2 * h + 40 },
  refPos: { x: -w + 10, y: -h - 10 },
  valuePos: { x: -w + 10, y: h + 10 },
  hideValue: true,
  keywords: [...d.keywords, 'block', 'functional block', 'block diagram', 'both amplifiers'],
  sim: packageBinding(d),
});

/**
 * B. Dual op-amp functional block: both amplifiers in one box. Inputs on the left (A: pins 3 +,
 * 2 −; B: 5 +, 6 −), outputs on the right (1, 7), V+ (8) at the top, V− (4) at the bottom.
 */
function dualBlock(d: IcDevice): SymbolDef {
  const w = 60;
  const h = 60;
  const A = DUAL_UNIT_PINS.A;
  const B = DUAL_UNIT_PINS.B;
  const frame = blockFrame(d, { w, h }, [
    { id: A.inp, side: 'left', at: -30 },
    { id: A.inn, side: 'left', at: -10 },
    { id: B.inp, side: 'left', at: 10 },
    { id: B.inn, side: 'left', at: 30 },
    { id: A.out, side: 'right', at: -20 },
    { id: B.out, side: 'right', at: 20 },
    { id: d.vp, side: 'top', at: 30 },
    { id: d.vn, side: 'bottom', at: 30 },
  ]);
  // Triangles: base x = −26, tip x = 10 (A: y −38 … −2, B: y 2 … 38); inputs enter the base.
  const amp = (cy: number) =>
    poly([[-26, cy - 18], [-26, cy + 18], [10, cy]], true) +
    line(-32, cy - 10, -26, cy - 10) + line(-32, cy + 10, -26, cy + 10) + line(10, cy, 34, cy) +
    plus(-21, cy - 10, 2.5) + minus(-21, cy + 10, 2.5);
  const extra = amp(-20) + amp(20);
  return blockDef(d, w, h, frame, extra, [label(-9, -20, 'A', 7), label(-9, 20, 'B', 7), label(-20, -50, d.part, 9), label(-20, 52, 'dual op-amp', 6)], 'both amplifiers (A and B) in one box');
}

/**
 * B. Comparator functional block (LM311): the input comparator drives the base of the output NPN
 * transistor, whose collector (7) and emitter (1) are separate pins; balance / strobe (5, 6).
 */
function comparatorBlock(d: IcDevice): SymbolDef {
  const w = 70;
  const h = 60;
  const b = d.binding.pins;
  const frame = blockFrame(d, { w, h }, [
    { id: b.inp, side: 'left', at: -30 },
    { id: b.inn, side: 'left', at: -10 },
    { id: b.bal, side: 'left', at: 20 },
    { id: b.strb, side: 'left', at: 40 },
    { id: b.c, side: 'right', at: -40 },
    { id: b.e, side: 'right', at: 0 },
    { id: b.vp, side: 'top', at: 30 },
    { id: b.vn, side: 'bottom', at: 30 },
  ]);
  const extra =
    // Comparator: base x = −36, y −40 … 0, tip (−4, −20).
    poly([[-36, -40], [-36, 0], [-4, -20]], true) +
    line(-52, -30, -36, -30) + line(-52, -10, -36, -10) +
    plus(-31, -30, 2.5) + minus(-31, -10, 2.5) +
    // Output transistor (NPN): base from the comparator, collector up to pin 7, emitter to pin 1.
    line(-4, -20, 14, -20) + line(14, -29, 14, -11) +
    line(14, -24, 26, -32) + line(26, -32, 26, -40) + line(26, -40, 48, -40) +
    line(14, -16, 26, -8) + arrowHead(14, -16, 26, -8, 5, 2.2) + line(26, -8, 26, 0) + line(26, 0, 48, 0) +
    // Balance / strobe pins: brought out, not simulated.
    line(-33, 20, -22, 20) + line(-33, 40, -22, 40) + circle(-20, 20, 2) + circle(-20, 40, 2);
  return blockDef(d, w, h, frame, extra, [
    label(-30, -50, d.part, 9),
    label(-14, 24, 'balance / strobe', 5.5, 'start'),
    label(-14, 34, '(not simulated)', 5.5, 'start'),
    label(37, 12, 'open collector', 5.5),
  ], 'the input comparator and the open-collector output transistor (collector and emitter on separate pins)');
}

const devices = (f: IcDevice['family']) => IC_DEVICES.filter((d) => d.family === f);

/** Dual op-amp units: amplifier A of each device (listed) and amplifier B (chosen in Properties). */
export const IC_UNIT_SYMBOLS: Record<IcUnit, SymbolDef[]> = {
  A: devices('dual-opamp').map((d) => dualUnit(d, 'A')),
  B: devices('dual-opamp').map((d) => dualUnit(d, 'B')),
};
/** Comparator schematic symbols (listed). */
export const IC_COMPARATOR_SYMBOLS: SymbolDef[] = devices('comparator').map(comparatorSymbol);
/** Functional blocks (listed). The 555's block is the existing `ne555` symbol (builtin/symbols.ts). */
export const IC_BLOCK_SYMBOLS: SymbolDef[] = [...devices('dual-opamp').map(dualBlock), ...devices('comparator').map(comparatorBlock)];

/** Listed in the Standard Library, in order: per device its schematic symbol, then its block. */
export const IC_LISTED_SYMBOLS: SymbolDef[] = IC_DEVICES.flatMap((d) => {
  const ids = icSymbolIds(d);
  const all = [...IC_UNIT_SYMBOLS.A, ...IC_COMPARATOR_SYMBOLS, ...IC_BLOCK_SYMBOLS];
  return [ids.units?.A, ids.symbol, ids.block].map((id) => all.find((s) => s.id === id)).filter((s): s is SymbolDef => !!s);
});
/** Resolvable but not listed (amplifier B of every dual op-amp). */
export const IC_UNLISTED_SYMBOLS: SymbolDef[] = IC_UNIT_SYMBOLS.B;

export { IC_UNITS };
