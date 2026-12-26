// V2.2.0 Example Library, "Digital Circuits & Logic": ten schematic / breadboard pairs built on the
// digital ICs (CD4017B, CD4026B, CD4013B, CD4093B, SN74HC595) and the SC56-11EWA display. Drawn with
// the same Sheet API as build.ts; checked by examples.test.ts (pinned readings), library.test.ts
// (every view, M7 equivalence) and src/sim/digitalExamples.test.ts (independent expected values,
// button / switch sequences). Not imported by the app.
//
// Breadboard conventions (CLAUDE.md): MEGO seated on the rails at the left end of a full board
// (TN / BN = +, TP / BP = GND, as MEGO's terminal order gives); jumpers between holes have no
// connector ends; Zoolark leads female at the instrument, male at the board, one GND lead.
// LED station at column c: resistor across the channel E(c)–G(c), signal jumper into the top strip,
// LED anode in A(c) with its cathode lead bent into the bottom GND rail BP(c + 1).

import type { Rotation } from '../../types';
import { MEGO, ZOOLARK } from '../testSymbols';
import { Sheet, type Example, type TranCheck } from './build';

const V: Rotation = 270;
const RED = '#dc2626';
const BLACK = '#111111';
const BLUE = '#2563eb';
const GREEN = '#16a34a';
const ORANGE = '#ea580c';
const PURPLE = '#9333ea';
const YELLOW = '#ca8a04';
const WHITE = '#e5e7eb';
const GREEN_LED = '#43a047';
const YELLOW_LED = '#fdd835';
const TRAN = { analysis: 'tran' as const };

// ───────────── Schematic helpers ─────────────

/** MEGO `ref` at (x, y): + terminal to a `net` label, − terminal to GND. */
function megoS(s: Sheet, ref: string, x: number, y: number, volts: number, net: string) {
  s.place(MEGO.id, ref, 'MEGO', x, y, 0, { config: { outputVoltage: volts } });
  s.wire(`${ref}.terminal-1`, { x: x + 90, y: y + 130 }, { x: x + 180, y: y + 130 }).label(net, x + 180, y + 130);
  return s.gnd(`${ref}.terminal-2`, 100);
}

/** 100 nF supply decoupling capacitor at (x, y), vertical: `net` on top, GND below. */
function decoupleS(s: Sheet, ref: string, x: number, y: number, net: string) {
  s.place('capacitor', ref, '100n', x, y, V);
  s.wire(`${ref}.1`, { x, y: y - 50 }).label(net, x, y - 50);
  return s.gnd(`${ref}.2`);
}

/** Supply pins of a logic IC: VDD up to a `net` label, VSS down to GND. */
function powerS(s: Sheet, ref: string, vdd: string, vss: string, net: string) {
  const a = s.p(`${ref}.${vdd}`);
  s.wire(a, { x: a.x, y: a.y - 20 }).label(net, a.x, a.y - 20);
  return s.gnd(`${ref}.${vss}`);
}

/** A pin wired `dx` sideways to a `net` label. */
function pinLabel(s: Sheet, term: string, dx: number, net: string) {
  const a = s.p(term);
  return s.wire(a, { x: a.x + dx, y: a.y }).label(net, a.x + dx, a.y);
}

/** A pin wired `dx` sideways, then to GND. */
function pinGnd(s: Sheet, term: string, dx: number, dy = 20) {
  const a = s.p(term);
  const b = { x: a.x + dx, y: a.y };
  s.wire(a, b, { x: b.x, y: b.y + dy });
  return s.gndAt(b.x, b.y + dy);
}

/**
 * NE555 astable (U1 at (x, y)): R1 from `net` to DIS, R2 DIS → THR / TRIG, C1 to GND, C2 10 nF on
 * CV; OUT to an `out` label. Layout of build.ts's NE555 example.
 */
function astableS(s: Sheet, x: number, y: number, r1: string, r2: string, c1: string, net: string, out: string) {
  const P = (dx: number, dy: number) => ({ x: x + dx, y: y + dy });
  s.place('ne555', 'U1', 'NE555', x, y)
    .place('resistor_us', 'R1', r1, x + 160, y - 100, V)
    .place('resistor_us', 'R2', r2, x + 160, y, V)
    .place('capacitor_pol', 'C1', c1, x + 160, y + 100, V)
    .place('capacitor', 'C2', '10n', x - 70, y + 80, V);
  s.wire(P(-60, -150), P(160, -150), `R1.1`).label(net, x - 60, y - 150);
  s.wire('U1.8', P(-10, -150)).wire('U1.4', P(10, -110), P(-10, -110));
  pinLabel(s, 'U1.3', 20, out);
  s.wire('U1.7', P(100, 10), P(100, -50), P(160, -50));
  s.wire('U1.5', P(-70, 20), 'C2.1');
  s.gnd('U1.1').gnd('C2.2');
  s.wire('R1.2', 'R2.1').wire('R2.2', 'C1.1').gnd('C1.2');
  s.wire('U1.2', P(-100, -20), P(-100, 200), P(220, 200), P(220, 50), P(160, 50)).wire('U1.6', P(-100, 0));
  return s;
}

/** Resistor + LED to GND, drawn left to right from point (x, y) (resistor first). */
function ledRowS(s: Sheet, x: number, y: number, r: string, rv: string, d: string, colour: 'Red' | 'Yellow' | 'Green') {
  const patch = colour === 'Green' ? { color: GREEN_LED } : colour === 'Yellow' ? { color: YELLOW_LED } : {};
  s.place('resistor_us', r, rv, x + 30, y).place('led', d, colour, x + 110, y, 0, patch);
  s.wire(`${r}.2`, `${d}.A`);
  return s;
}

// ───────────── Breadboard helpers ─────────────

/** Full breadboard BB1 with MEGO `ref` seated on the rails at its left end (TN / BN = +, TP / BP = GND). */
function boardB(s: Sheet, ref: string, volts: number) {
  s.place('bb-full-830', 'BB1', '', 760, 260);
  return s.seat(MEGO.id, ref, 'MEGO', 'BB1.TN3', 90, { config: { outputVoltage: volts } }, 'terminal-1');
}

/** 100 nF ceramic across the top rails: lead 1 in TN(col) (+), lead 2 bent into TP(col + 2) (GND). */
function decoupleB(s: Sheet, ref: string, col: number) {
  return s.seat('bb-cap-ceramic', ref, '100n', `BB1.TN${col}`, 0, { leads: { '2': { x: 10, y: 10 } } });
}

/**
 * NE555 astable on BB1 with pin 1 in E(c) (c = 9 or another column whose c … c + 4 rails exist):
 * R1 from the + rail to DIS, R2 DIS → column c + 5 (jumpered to THR), C1 on TRIG / GND, C2 on CV
 * (lead bent to the GND rail), TRIG ↔ THR jumper; OUT is column c + 2, rows A–D.
 */
function astableB(s: Sheet, c: number, r1: string, r2: string, c1: string) {
  s.seat('bb-ne555', 'U1', 'NE555', `BB1.E${c}`)
    .seat('bb-resistor', 'R1', r1, `BB1.J${c + 1}`, 90)
    .seat('bb-resistor', 'R2', r2, `BB1.H${c + 1}`)
    .seat('bb-cap-electrolytic', 'C1', c1, `BB1.D${c + 1}`, 180)
    .seat('bb-cap-ceramic', 'C2', '10n', `BB1.J${c + 3}`, 90, { leads: { '2': { x: 20, y: 10 } } });
  s.jumper(`BB1.J${c}`, `BB1.TN${c}`, RED).jumper(`BB1.A${c + 3}`, `BB1.BN${c + 2}`, RED).jumper(`BB1.A${c}`, `BB1.BP${c}`, BLACK);
  s.jumper(`BB1.G${c + 5}`, `BB1.G${c + 2}`, YELLOW, 10).jumper(`BB1.C${c + 1}`, `BB1.I${c + 2}`, BLUE, 25);
  return s;
}

/** LED station at column c (see the header): resistor E(c)–G(c), LED anode A(c), cathode into BP(c + 1). */
function stationB(s: Sheet, c: number, r: string, rv: string, d: string, colour: 'Red' | 'Yellow' | 'Green') {
  const patch = colour === 'Green' ? { color: GREEN_LED } : colour === 'Yellow' ? { color: YELLOW_LED } : {};
  s.seat('bb-resistor', r, rv, `BB1.E${c}`, 90).seat('bb-led', d, colour, `BB1.A${c}`, 0, { ...patch, leads: { '2': { x: 10, y: 40 } } });
  return s;
}

// ───────────── 1. Three LED Sequencer (NE555 + CD4017B) ─────────────

// NE555: R1 10k, R2 68k, C1 4.7 µF → T = 0.693 (R1 + 2 R2) C1 ≈ 0.476 s (f ≈ 2.10 Hz).
// CD4017B: Q0 red, Q1 yellow, Q2 green; Q3 → RESET makes a three-step cycle (3 T ≈ 1.43 s).
const SEQ_TRAN: TranCheck[] = [
  { probe: 'CLK', measure: 'frequency', from: 1, text: '2.099 Hz' },
  { probe: 'I(red)', measure: 'max', text: '5.793 mA' },
  { probe: 'I(green)', measure: 'frequency', from: 1, text: '699.7 mHz' },
  { probe: 'I(red)', at: 0.3, text: '5.793 mA' },
  { probe: 'I(yellow)', at: 0.8, text: '5.715 mA' },
  { probe: 'I(green)', at: 1.3, text: '5.637 mA' },
  { probe: 'I(red)', at: 1.8, text: '5.793 mA' },
];

function sequencerSchem(): Example {
  const s = megoS(new Sheet(), 'PS1', 60, 300, 9, '+9V').setup({ ...TRAN, stop: 3 });
  astableS(s, 440, 300, '10k', '68k', '4.7u', '+9V', 'CLK');
  s.place('cd4017', 'U2', 'CD4017B', 940, 300);
  powerS(s, 'U2', '16', '8', '+9V');
  pinLabel(s, 'U2.14', -40, 'CLK');
  pinGnd(s, 'U2.13', -20, 30);
  pinLabel(s, 'U2.15', -60, 'RST');
  const q3 = s.p('U2.7');
  s.wire(q3, { x: q3.x + 10, y: q3.y }, { x: q3.x + 10, y: q3.y + 100 }, { x: q3.x + 30, y: q3.y + 100 }).label('RST', q3.x + 30, q3.y + 100);
  // Q0 / Q1 / Q2 (pins 3, 2, 4, 10 apart) fan out to rows 60 apart without crossings.
  const q0 = s.p('U2.3');
  const x0 = q0.x + 60;
  s.wire('U2.3', { x: q0.x + 20, y: q0.y }, { x: q0.x + 20, y: q0.y - 100 }, { x: x0, y: q0.y - 100 });
  s.wire('U2.2', { x: q0.x + 30, y: q0.y + 10 }, { x: q0.x + 30, y: q0.y - 40 }, { x: x0, y: q0.y - 40 });
  s.wire('U2.4', { x: x0, y: q0.y + 20 });
  ledRowS(s, x0, q0.y - 100, 'R3', '1k', 'D1', 'Red');
  ledRowS(s, x0, q0.y - 40, 'R4', '1k', 'D2', 'Yellow');
  ledRowS(s, x0, q0.y + 20, 'R5', '1k', 'D3', 'Green');
  const k = s.p('D1.K');
  s.wire('D1.K', { x: k.x + 20, y: k.y }, { x: k.x + 20, y: k.y + 150 }).gndAt(k.x + 20, k.y + 150);
  s.wire('D2.K', { x: k.x + 20, y: k.y + 60 }).wire('D3.K', { x: k.x + 20, y: k.y + 120 });
  decoupleS(s, 'C3', 830, 150, '+9V');
  decoupleS(s, 'C4', 300, 130, '+9V');
  s.probeV('U1.3', 'CLK', BLUE).probeI('D1', 'I(red)', RED).probeI('D2', 'I(yellow)', YELLOW).probeI('D3', 'I(green)', GREEN);
  return { file: '45-three-led-sequencer-schematic', doc: s.doc, expect: {}, tran: SEQ_TRAN };
}

function sequencerBoard(): Example {
  const s = boardB(new Sheet(), 'PS1', 9).setup({ ...TRAN, stop: 3 });
  astableB(s, 9, '10k', '68k', '4.7u');
  decoupleB(s, 'C4', 15);
  // CD4017B, pin 1 in E21: bottom strips 21 Q5, 22 Q1, 23 Q0, 24 Q2, 25 Q6, 26 Q7, 27 Q3, 28 VSS;
  // top strips 21 VDD, 22 RESET, 23 CLOCK, 24 INHIBIT, 25 CO, 26 Q9, 27 Q4, 28 Q8.
  s.seat('bb-cd4017', 'U2', 'CD4017B', 'BB1.E21');
  decoupleB(s, 'C3', 21);
  s.jumper('BB1.J21', 'BB1.TN22', RED).jumper('BB1.A28', 'BB1.BP28', BLACK).jumper('BB1.J24', 'BB1.TP24', BLACK);
  s.jumper('BB1.B11', 'BB1.I23', ORANGE, 30); // 555 OUT → CLOCK
  s.jumper('BB1.D27', 'BB1.H22', PURPLE, 20); // Q3 → RESET
  stationB(s, 33, 'R3', '1k', 'D1', 'Red').jumper('BB1.C23', 'BB1.J33', RED, 30);
  stationB(s, 36, 'R4', '1k', 'D2', 'Yellow').jumper('BB1.C22', 'BB1.J36', YELLOW, 40);
  stationB(s, 39, 'R5', '1k', 'D3', 'Green').jumper('BB1.C24', 'BB1.J39', GREEN, 50);
  s.mountAll();
  s.probeV('U1.3', 'CLK', BLUE).probeI('D1', 'I(red)', RED).probeI('D2', 'I(yellow)', YELLOW).probeI('D3', 'I(green)', GREEN);
  return { file: '45-three-led-sequencer-breadboard', doc: s.doc, expect: {}, tran: SEQ_TRAN };
}

// ───────────── More schematic helpers ─────────────

const pwrCount = new WeakMap<Sheet, number>();
/** A GND symbol at the end of a `dx` stub from a pin, pointing away from the part. */
function gndSide(s: Sheet, term: string, dx: number) {
  const a = s.p(term);
  const b = { x: a.x + dx, y: a.y };
  s.wire(a, b);
  const n = (pwrCount.get(s) ?? 0) + 1;
  pwrCount.set(s, n);
  return s.place('gnd', `#PWRS${n}`, 'GND', b.x, b.y, dx < 0 ? 270 : 90);
}

/** Several pins joined on a vertical bus at x = `x` that ends in a GND symbol below the last one. */
function gndBus(s: Sheet, terms: string[], x: number) {
  const ys = terms.map((t) => {
    const a = s.p(t);
    s.wire(a, { x, y: a.y });
    return a.y;
  });
  const y1 = Math.max(...ys) + 30;
  s.wire({ x, y: Math.min(...ys) }, { x, y: y1 });
  return s.gndAt(x, y1);
}

type Colour = 'Red' | 'Yellow' | 'Green';
const ledPatch = (c: Colour) => (c === 'Green' ? { color: GREEN_LED } : c === 'Yellow' ? { color: YELLOW_LED } : {});

/**
 * One LED per output, in columns 60 apart from x0 to the right: each output runs right, then up
 * into its resistor, the LED above it, cathodes on a bus at y = yBus ending in GND. The first
 * output (top pin) takes the first column, so no wire crosses another.
 */
function ledColumnsS(s: Sheet, terms: string[], x0: number, yBus: number, r0: number, d0: number, rv: string, colours: Colour[], dx = 60) {
  terms.forEach((t, k) => {
    const o = s.p(t);
    const x = x0 + dx * k;
    s.place('resistor_us', `R${r0 + k}`, rv, x, yBus + 140, V).place('led', `D${d0 + k}`, colours[k % colours.length], x, yBus + 60, 90, ledPatch(colours[k % colours.length]));
    s.wire(o, { x, y: o.y }, `R${r0 + k}.2`).wire(`R${r0 + k}.1`, `D${d0 + k}.A`).wire(`D${d0 + k}.K`, { x, y: yBus });
  });
  const xe = x0 + dx * terms.length;
  s.wire({ x: x0, y: yBus }, { x: xe, y: yBus }, { x: xe, y: yBus + 30 });
  return s.gndAt(xe, yBus + 30);
}

/**
 * CD4026B (U3 at (x, y)) driving the SC56-11EWA display DS1 (below right) through R10 … R16
 * (1 kΩ, a … g); INHIBIT and RESET to GND, DISPLAY ENABLE IN to `net`, CLOCK on `clk`.
 */
function counterDisplayS(s: Sheet, x: number, y: number, clk: string, net: string) {
  // Outputs a … g leave the right side 10 apart (a on top); each runs right to its own resistor
  // column (a farthest), drops through the resistor to its own row and runs straight into the
  // display, whose segment pins are in the same order: no crossings.
  s.place('cd4026', 'U3', 'CD4026B', x, y).place('seg7_cc', 'DS1', 'SC56-11EWA', x + 590, y + 200);
  powerS(s, 'U3', '16', '8', net);
  pinLabel(s, 'U3.1', -30, clk);
  gndSide(s, 'U3.2', -20);
  gndSide(s, 'U3.15', -20);
  pinLabel(s, 'U3.3', -30, net);
  const segs: [string, string][] = [['10', '7'], ['12', '6'], ['13', '4'], ['9', '2'], ['11', '1'], ['6', '9'], ['7', '10']];
  segs.forEach(([u, d], k) => {
    const o = s.p(`U3.${u}`);
    const xr = x + 120 + 60 * (6 - k);
    const r = `R${10 + k}`;
    s.place('resistor_us', r, '1k', xr, y + 100, V);
    s.wire(o, { x: xr, y: o.y }, `${r}.1`).wire(`${r}.2`, { x: xr, y: y + 160 + 10 * k }, `DS1.${d}`);
  });
  return s.gnd('DS1.3');
}

/**
 * Push button S1 from `net` with RC debounce (R6 10 kΩ, C5 1 µF, R7 100 kΩ to GND) into two
 * CD4093B Schmitt NAND gates (U2, inputs tied) in series: `out` goes high on each press, clean.
 * Gates 3 and 4 are unused: their inputs go to GND. Button at (x, y), U2 at (x + 330, y + 70).
 */
function debounceS(s: Sheet, x: number, y: number, net: string, out: string) {
  s.place('pushbutton', 'S1', '', x, y)
    .place('resistor_us', 'R6', '10k', x + 80, y)
    .place('capacitor_pol', 'C5', '1u', x + 140, y + 50, V)
    .place('resistor_us', 'R7', '100k', x + 220, y + 50, V)
    .place('cd4093', 'U2', 'CD4093B', x + 330, y + 70);
  pinLabel(s, 'S1.1', -20, net);
  s.wire('S1.2', 'R6.1').wire('R6.2', { x: x + 140, y }, 'C5.1').wire({ x: x + 140, y }, { x: x + 220, y }, 'R7.1').gnd('C5.2').gnd('R7.2');
  s.wire({ x: x + 220, y }, 'U2.1').wire('U2.2', { x: x + 270, y: y + 20 }, { x: x + 270, y });
  pinLabel(s, 'U2.3', 20, 'NX');
  pinLabel(s, 'U2.5', -40, 'NX');
  s.wire('U2.6', { x: x + 270, y: y + 60 }, { x: x + 270, y: y + 40 });
  pinLabel(s, 'U2.4', 20, out);
  gndBus(s, ['U2.8', 'U2.9', 'U2.12', 'U2.13'], x + 270);
  return powerS(s, 'U2', '14', '7', net);
}

/** Zoolark Z1 at (x, y): WAV / CH1 / CH2 wired to labels (null = unused), one GND wire. */
function zoolarkS(s: Sheet, x: number, y: number, cfg: object, wav: string | null, ch1: string, ch2: string) {
  s.place(ZOOLARK.id, 'Z1', 'Zoolark', x, y, 0, { config: cfg });
  if (wav) s.wire('Z1.wav', { x: x + 60, y }, { x: x + 60, y: y + 150 }, { x: x - 40, y: y + 150 }).label(wav, x - 40, y + 150);
  s.wire('Z1.ch1', { x: x + 50, y: y + 20 }, { x: x + 50, y: y + 130 }, { x: x - 40, y: y + 130 }).label(ch1, x - 40, y + 130);
  s.wire('Z1.ch2', { x: x + 40, y: y + 30 }, { x: x + 40, y: y + 110 }, { x: x - 40, y: y + 110 }).label(ch2, x - 40, y + 110);
  s.wire('Z1.gnd', { x: x + 120, y }, { x: x + 120, y: y + 80 });
  return s.gndAt(x + 120, y + 80);
}

// ───────────── More breadboard helpers ─────────────

/**
 * CD4026B (U3, pin 1 in E26) with R10 … R16 across the channel in columns 36 … 42 and the display
 * DS1 (pin 1 in C45, rows C / G, columns 45 … 49). Strips of U3: bottom 26 CLOCK, 27 INHIBIT,
 * 28 DEI, 29 DEO, 30 CO, 31 f, 32 g, 33 VSS; top 26 VDD, 27 RESET, 28 ungated c, 29 c, 30 b, 31 e,
 * 32 a, 33 d. Display strips: bottom 45 e, 46 d, 47 K, 48 c, 49 DP; top 45 g, 46 f, 47 K, 48 a, 49 b.
 */
function counterDisplayB(s: Sheet) {
  // Display DS1 straddles the channel at column 50: top g 50, f 51, K 52, a 53, b 54; bottom
  // e 50, d 51, K 52, c 53, dp 54. Every resistor crosses the channel, so it changes side: d / e / c
  // (columns 36 / 37 / 38) take a chip output from the top strips to the bottom-row pins; b / a / f / g
  // (39 / 40 / 41 / 42) take it from the bottom strips to the top-row pins. a and b leave the chip on
  // top, so they cross through short bridges in the free columns 34 and 35. Every jumper stays in
  // one half of the board and the arcs in a row are nested: nothing runs over a part.
  s.seat('bb-cd4026', 'U3', 'CD4026B', 'BB1.E26').seat('bb-seg7-cc', 'DS1', 'SC56-11EWA', 'BB1.C50');
  decoupleB(s, 'C6', 29);
  s.jumper('BB1.J26', 'BB1.TN27', RED).jumper('BB1.A33', 'BB1.BP33', BLACK).jumper('BB1.B27', 'BB1.BP27', BLACK);
  s.jumper('BB1.J27', 'BB1.TP28', BLACK).jumper('BB1.A28', 'BB1.BN28', RED);
  const cols: [string, number][] = [['R13', 36], ['R14', 37], ['R12', 38], ['R11', 39], ['R10', 40], ['R15', 41], ['R16', 42]];
  for (const [r, c] of [...cols].sort((p, q) => p[0].localeCompare(q[0]))) s.seat('bb-resistor', r, '1k', `BB1.E${c}`, 90);
  // Chip → resistors, top half: c 29 → 38, e 31 → 37, d 33 → 36; bridges b 30 → 35, a 32 → 34.
  s.jumper('BB1.J29', 'BB1.J38', ORANGE, 14).jumper('BB1.J30', 'BB1.J35', ORANGE, 8);
  s.jumper('BB1.I31', 'BB1.I37', ORANGE, 10).jumper('BB1.I32', 'BB1.I34', ORANGE, 5);
  s.jumper('BB1.H33', 'BB1.H36', ORANGE, 6);
  s.jumper('BB1.F34', 'BB1.E34', ORANGE, 0).jumper('BB1.F35', 'BB1.E35', ORANGE, 0);
  // Bottom half: g 32 → 42, a 34 → 40, b 35 → 39 (row D), f 31 → 41 (row C).
  s.jumper('BB1.D32', 'BB1.D42', ORANGE, -10).jumper('BB1.D34', 'BB1.D40', ORANGE, -7).jumper('BB1.D35', 'BB1.D39', ORANGE, -5);
  s.jumper('BB1.C31', 'BB1.C41', ORANGE, -8);
  // Resistors → display: bottom d 36 → 51, e 37 → 50 (row A), c 38 → 53 (row B); top b 39 → 54,
  // a 40 → 53 (row J), f 41 → 51, g 42 → 50 (row I).
  s.jumper('BB1.A36', 'BB1.A51', GREEN, -12).jumper('BB1.A37', 'BB1.A50', GREEN, -9).jumper('BB1.B38', 'BB1.B53', GREEN, -8);
  s.jumper('BB1.J39', 'BB1.J54', GREEN, 12).jumper('BB1.J40', 'BB1.J53', GREEN, 9);
  s.jumper('BB1.I41', 'BB1.I51', GREEN, 8).jumper('BB1.I42', 'BB1.I50', GREEN, 6);
  return s.jumper('BB1.A52', 'BB1.BP52', BLACK);
}

/**
 * Push button S1 (E4 / E6) with RC debounce into CD4093B U2 (pin 1 in E14), as debounceS. Strips:
 * button + side column 4 (to the + rail), node column 6 → R6 10 kΩ (C6–C10) → column 10 = X;
 * C5 1 µF (+ B10, − B11 → GND); R7 100 kΩ across the channel E10–G10, top 10 → GND. U2 strips:
 * bottom 14 A1, 15 B1, 16 Y1, 17 Y2, 18 A2, 19 B2, 20 VSS; top 14 VDD, 15 B4, 16 A4, 17 Y4, 18 Y3,
 * 19 B3, 20 A3. The clean output Y2 is column 17 (bottom).
 */
function debounceB(s: Sheet) {
  s.seat('bb-button', 'S1', '', 'BB1.E4')
    .seat('bb-resistor', 'R6', '10k', 'BB1.C6')
    .seat('bb-cap-electrolytic', 'C5', '1u', 'BB1.B10')
    .seat('bb-resistor', 'R7', '100k', 'BB1.E10', 90)
    .seat('bb-cd4093', 'U2', 'CD4093B', 'BB1.E14');
  decoupleB(s, 'C4', 16);
  s.jumper('BB1.J4', 'BB1.TN4', RED).jumper('BB1.A11', 'BB1.BP11', BLACK).jumper('BB1.J10', 'BB1.TP10', BLACK);
  s.jumper('BB1.A10', 'BB1.A14', WHITE, -10).jumper('BB1.B14', 'BB1.B15', WHITE, 6);
  s.jumper('BB1.C16', 'BB1.C18', WHITE, -4).jumper('BB1.D18', 'BB1.D19', WHITE, 6);
  s.jumper('BB1.J14', 'BB1.TN15', RED).jumper('BB1.A20', 'BB1.BP21', BLACK);
  return s.jumper('BB1.J15', 'BB1.TP15', BLACK).jumper('BB1.J16', 'BB1.TP16', BLACK).jumper('BB1.J19', 'BB1.TP19', BLACK).jumper('BB1.J20', 'BB1.TP21', BLACK);
}

// ───────────── 2. Ten LED Chaser (NE555 + CD4017B) ─────────────

// NE555: R1 1k, R2 33k, C1 4.7 µF → f = 1.44 / ((R1 + 2 R2) C1) ≈ 4.57 Hz; ten steps ≈ 2.19 s.
const CHASER_TRAN: TranCheck[] = [
  { probe: 'CLK', measure: 'frequency', from: 1, text: '4.507 Hz' },
  { probe: 'I(D1)', measure: 'max', text: '5.793 mA' },
  { probe: 'I(D10)', measure: 'max', text: '5.793 mA' },
  { probe: 'CARRY', measure: 'frequency', from: 0.5, text: '450.7 mHz' },
];
const Q_PINS = ['3', '2', '4', '7', '10', '1', '5', '6', '9', '11'];

function chaserSchem(): Example {
  const s = megoS(new Sheet(), 'PS1', 60, 300, 9, '+9V').setup({ ...TRAN, stop: 5 });
  astableS(s, 440, 300, '1k', '33k', '4.7u', '+9V', 'CLK');
  s.place('cd4017', 'U2', 'CD4017B', 940, 330);
  powerS(s, 'U2', '16', '8', '+9V');
  pinLabel(s, 'U2.14', -40, 'CLK');
  gndSide(s, 'U2.13', -20);
  gndSide(s, 'U2.15', -20);
  ledColumnsS(s, Q_PINS.map((p) => `U2.${p}`), 1040, 40, 3, 1, '1k', ['Red']);
  decoupleS(s, 'C3', 830, 170, '+9V');
  decoupleS(s, 'C4', 300, 130, '+9V');
  s.probeV('U1.3', 'CLK', BLUE).probeV('U2.12', 'CARRY', PURPLE).probeI('D1', 'I(D1)', RED).probeI('D10', 'I(D10)', ORANGE);
  return { file: '46-ten-led-chaser-schematic', doc: s.doc, expect: {}, tran: CHASER_TRAN };
}

function chaserBoard(): Example {
  const s = boardB(new Sheet(), 'PS1', 9).setup({ ...TRAN, stop: 5 });
  astableB(s, 9, '1k', '33k', '4.7u');
  decoupleB(s, 'C4', 15);
  s.seat('bb-cd4017', 'U2', 'CD4017B', 'BB1.E21');
  decoupleB(s, 'C3', 25);
  s.jumper('BB1.J21', 'BB1.TN22', RED).jumper('BB1.A28', 'BB1.BP28', BLACK).jumper('BB1.J24', 'BB1.TP24', BLACK).jumper('BB1.J22', 'BB1.TP23', BLACK);
  s.jumper('BB1.B11', 'BB1.I23', ORANGE, 30);
  // Q0 … Q9 strips (b = rows A–D, t = rows G–J): 23b 22b 24b 27b 27t 21b 25b 26b 28t 26t.
  const from = ['C23', 'C22', 'C24', 'C27', 'H27', 'C21', 'C25', 'C26', 'H28', 'H26'];
  from.forEach((h, k) => {
    const c = 33 + 3 * k;
    stationB(s, c, `R${3 + k}`, '1k', `D${1 + k}`, 'Red').jumper(`BB1.${h}`, `BB1.J${c}`, k % 2 ? YELLOW : BLUE, 6 + k);
  });
  s.mountAll();
  s.probeV('U1.3', 'CLK', BLUE).probeV('U2.12', 'CARRY', PURPLE).probeI('D1', 'I(D1)', RED).probeI('D10', 'I(D10)', ORANGE);
  return { file: '46-ten-led-chaser-breadboard', doc: s.doc, expect: {}, tran: CHASER_TRAN };
}

// ───────────── 3. Traffic Light Controller (NE555 + CD4017B) ─────────────

// One cycle = 10 clock periods: red while CARRY OUT is high (counts 0–4, 5 T), green through the
// diode OR of Q5 … Q8 (4 T), yellow on Q9 (1 T). NE555 as in example 1 (T ≈ 0.476 s).
const TRAFFIC_TRAN: TranCheck[] = [
  { probe: 'CLK', measure: 'frequency', from: 1, text: '2.099 Hz' },
  { probe: 'I(red)', at: 1.5, text: '5.793 mA' },
  { probe: 'I(green)', at: 1.5, text: '0 A' },
  { probe: 'I(green)', at: 3.5, text: '5.121 mA' },
  { probe: 'I(red)', at: 3.5, text: '0 A' },
  { probe: 'I(yellow)', at: 4.6, text: '5.715 mA' },
  { probe: 'I(red)', at: 5.5, text: '5.793 mA' },
];


function trafficSchem(): Example {
  const s = megoS(new Sheet(), 'PS1', 60, 300, 9, '+9V').setup({ ...TRAN, stop: 6 });
  astableS(s, 440, 300, '10k', '68k', '4.7u', '+9V', 'CLK');
  s.place('cd4017', 'U2', 'CD4017B', 940, 330);
  powerS(s, 'U2', '16', '8', '+9V');
  pinLabel(s, 'U2.14', -40, 'CLK');
  gndSide(s, 'U2.13', -20);
  gndSide(s, 'U2.15', -20);
  // Outputs run right, then down; the lowest pin takes the nearest column (no crossings).
  const col = (pin: string, x: number) => {
    const o = s.p(`U2.${pin}`);
    s.wire(o, { x, y: o.y }, { x, y: 410 });
  };
  // CARRY OUT → R3 → red LED; Q9 → R4 → yellow LED.
  s.place('resistor_us', 'R3', '1k', 1040, 450, V).place('led', 'D1', 'Red', 1040, 540, V);
  s.place('resistor_us', 'R4', '1k', 1120, 450, V).place('led', 'D2', 'Yellow', 1120, 540, V, ledPatch('Yellow'));
  col('12', 1040);
  col('11', 1120);
  s.wire({ x: 1040, y: 410 }, 'R3.1').wire('R3.2', 'D1.A').gnd('D1.K');
  s.wire({ x: 1120, y: 410 }, 'R4.1').wire('R4.2', 'D2.A').gnd('D2.K');
  // Q8 … Q5 → D4 … D7 (1N4148) onto the green bus → R5 → green LED.
  (['9', '6', '5', '1'] as const).forEach((pin, k) => {
    const x = 1200 + 80 * k;
    s.place('diode', `D${4 + k}`, '1N4148', x, 440, V);
    col(pin, x);
    s.wire(`D${4 + k}.K`, { x, y: 500 });
  });
  s.place('resistor_us', 'R5', '1k', 1520, 560, V).place('led', 'D3', 'Green', 1520, 650, V, ledPatch('Green'));
  s.wire({ x: 1200, y: 500 }, { x: 1520, y: 500 }, 'R5.1');
  s.wire('R5.2', 'D3.A').gnd('D3.K');
  decoupleS(s, 'C3', 830, 170, '+9V');
  decoupleS(s, 'C4', 300, 130, '+9V');
  s.probeV('U1.3', 'CLK', BLUE).probeI('D1', 'I(red)', RED).probeI('D2', 'I(yellow)', YELLOW).probeI('D3', 'I(green)', GREEN);
  return { file: '47-traffic-light-schematic', doc: s.doc, expect: {}, tran: TRAFFIC_TRAN };
}

function trafficBoard(): Example {
  const s = boardB(new Sheet(), 'PS1', 9).setup({ ...TRAN, stop: 6 });
  astableB(s, 9, '10k', '68k', '4.7u');
  decoupleB(s, 'C4', 15);
  s.seat('bb-cd4017', 'U2', 'CD4017B', 'BB1.E21');
  decoupleB(s, 'C3', 25);
  s.jumper('BB1.J21', 'BB1.TN22', RED).jumper('BB1.A28', 'BB1.BP28', BLACK).jumper('BB1.J24', 'BB1.TP24', BLACK).jumper('BB1.J22', 'BB1.TP23', BLACK);
  s.jumper('BB1.B11', 'BB1.I23', ORANGE, 30);
  stationB(s, 33, 'R3', '1k', 'D1', 'Red').jumper('BB1.I25', 'BB1.J33', RED, 8);
  stationB(s, 36, 'R4', '1k', 'D2', 'Yellow').jumper('BB1.I26', 'BB1.J36', YELLOW, 10);
  // Diodes across the channel (anode bottom E, cathode top G) in columns 42, 44, 46, 48; their top
  // strips are joined and feed the green station (column 51). Q5 … Q8 → D7 … D4, as in the schematic.
  (['C21', 'C25', 'C26', 'H28'] as const).forEach((h, k) => {
    const c = 42 + 2 * k;
    s.seat('bb-diode', `D${7 - k}`, '1N4148', `BB1.E${c}`, 90).jumper(`BB1.${h}`, `BB1.C${c}`, BLUE, -(8 + 3 * k));
  });
  s.jumper('BB1.J42', 'BB1.J44', GREEN, 6).jumper('BB1.I44', 'BB1.I46', GREEN, 6).jumper('BB1.J46', 'BB1.J48', GREEN, 6);
  stationB(s, 51, 'R5', '1k', 'D3', 'Green').jumper('BB1.I48', 'BB1.J51', GREEN, 8);
  s.mountAll();
  s.probeV('U1.3', 'CLK', BLUE).probeI('D1', 'I(red)', RED).probeI('D2', 'I(yellow)', YELLOW).probeI('D3', 'I(green)', GREEN);
  return { file: '47-traffic-light-breadboard', doc: s.doc, expect: {}, tran: TRAFFIC_TRAN };
}

// ───────────── 4. Push Button Digital Counter (CD4093B debounce + CD4026B + display) ─────────────

const PUSH_EXPECT: Record<string, string> = { 'I(a)': '5.765 mA', 'I(b)': '5.765 mA', 'I(g)': '0 A' };

function pushCounterSchem(): Example {
  const s = megoS(new Sheet(), 'PS1', 60, 420, 9, '+9V');
  debounceS(s, 340, 150, '+9V', 'CLK');
  counterDisplayS(s, 1040, 260, 'CLK', '+9V');
  decoupleS(s, 'C4', 560, 450, '+9V');
  decoupleS(s, 'C6', 900, 130, '+9V');
  s.probeI('R10', 'I(a)', RED).probeI('R11', 'I(b)', BLUE).probeI('R16', 'I(g)', ORANGE);
  return { file: '48-push-button-counter-schematic', doc: s.doc, expect: PUSH_EXPECT };
}

function pushCounterBoard(): Example {
  const s = boardB(new Sheet(), 'PS1', 9);
  debounceB(s);
  counterDisplayB(s);
  s.jumper('BB1.B17', 'BB1.C26', WHITE, -12).mountAll();
  s.probeI('R10', 'I(a)', RED).probeI('R11', 'I(b)', BLUE).probeI('R16', 'I(g)', ORANGE);
  return { file: '48-push-button-counter-breadboard', doc: s.doc, expect: PUSH_EXPECT };
}

// ───────────── 5. Automatic Digital Counter (NE555 + CD4026B + display) ─────────────

// NE555: R1 10k, R2 68k, C1 2.2 µF → f = 1.44 / (146 kΩ · 2.2 µF) ≈ 4.48 Hz.
const AUTO_TRAN: TranCheck[] = [
  { probe: 'CLK', measure: 'frequency', from: 1, text: '4.485 Hz' },
  { probe: 'CARRY', measure: 'frequency', from: 1, text: '448.5 mHz' },
  { probe: 'I(a)', measure: 'max', text: '5.765 mA' },
  { probe: 'I(g)', at: 0.3, text: '0 A' },
];

function autoCounterSchem(): Example {
  const s = megoS(new Sheet(), 'PS1', 60, 300, 9, '+9V').setup({ ...TRAN, stop: 6 });
  astableS(s, 440, 300, '10k', '68k', '2.2u', '+9V', 'CLK');
  counterDisplayS(s, 1040, 260, 'CLK', '+9V');
  decoupleS(s, 'C4', 300, 130, '+9V');
  decoupleS(s, 'C6', 900, 130, '+9V');
  s.probeV('U1.3', 'CLK', BLUE).probeV('U3.5', 'CARRY', PURPLE).probeI('R10', 'I(a)', RED).probeI('R16', 'I(g)', ORANGE);
  return { file: '49-automatic-counter-schematic', doc: s.doc, expect: {}, tran: AUTO_TRAN };
}

function autoCounterBoard(): Example {
  const s = boardB(new Sheet(), 'PS1', 9).setup({ ...TRAN, stop: 6 });
  astableB(s, 9, '10k', '68k', '2.2u');
  decoupleB(s, 'C4', 15);
  counterDisplayB(s);
  s.jumper('BB1.B11', 'BB1.C26', ORANGE, -14).mountAll();
  s.probeV('U1.3', 'CLK', BLUE).probeV('U3.5', 'CARRY', PURPLE).probeI('R10', 'I(a)', RED).probeI('R16', 'I(g)', ORANGE);
  return { file: '49-automatic-counter-breadboard', doc: s.doc, expect: {}, tran: AUTO_TRAN };
}

// ───────────── 6. Push Button Toggle Switch (CD4093B debounce + CD4013B) ─────────────

const TOGGLE_EXPECT: Record<string, string> = { 'V(CLK)': '0 V', 'V(Q̄)': '9.000 V', 'I(LED)': '0 A' };

function toggleSchem(): Example {
  const s = megoS(new Sheet(), 'PS1', 60, 420, 9, '+9V');
  debounceS(s, 340, 150, '+9V', 'CLK');
  s.place('cd4013', 'U3', 'CD4013B', 1040, 300);
  powerS(s, 'U3', '14', '7', '+9V');
  gndSide(s, 'U3.6', -20);
  pinLabel(s, 'U3.5', -30, 'NQ');
  pinLabel(s, 'U3.3', -30, 'CLK');
  gndSide(s, 'U3.4', -20);
  gndBus(s, ['U3.8', 'U3.9', 'U3.11', 'U3.10'], 960);
  pinLabel(s, 'U3.2', 20, 'NQ');
  const q = s.p('U3.1');
  s.wire(q, { x: q.x + 40, y: q.y });
  ledRowS(s, q.x + 40, q.y, 'R8', '1k', 'D1', 'Red');
  s.gnd('D1.K');
  decoupleS(s, 'C4', 560, 450, '+9V');
  decoupleS(s, 'C6', 900, 130, '+9V');
  s.probeV('U2.4', 'V(CLK)', BLUE).probeV('U3.2', 'V(Q̄)', PURPLE).probeI('D1', 'I(LED)', RED);
  return { file: '50-push-button-toggle-schematic', doc: s.doc, expect: TOGGLE_EXPECT };
}

function toggleBoard(): Example {
  const s = boardB(new Sheet(), 'PS1', 9);
  debounceB(s);
  // CD4013B, pin 1 in E26: bottom 26 Q1, 27 Q̄1, 28 CLOCK1, 29 RESET1, 30 DATA1, 31 SET1, 32 VSS;
  // top 26 VDD, 27 Q2, 28 Q̄2, 29 CLOCK2, 30 RESET2, 31 DATA2, 32 SET2.
  s.seat('bb-cd4013', 'U3', 'CD4013B', 'BB1.E26');
  decoupleB(s, 'C6', 33);
  s.jumper('BB1.J26', 'BB1.TN27', RED).jumper('BB1.A32', 'BB1.BP33', BLACK).jumper('BB1.A29', 'BB1.BP29', BLACK).jumper('BB1.A31', 'BB1.BP31', BLACK);
  s.jumper('BB1.C27', 'BB1.C30', PURPLE, 3).jumper('BB1.B17', 'BB1.B28', WHITE, 0);
  s.jumper('BB1.J29', 'BB1.TP29', BLACK).jumper('BB1.J30', 'BB1.TP30', BLACK).jumper('BB1.J31', 'BB1.TP31', BLACK).jumper('BB1.J32', 'BB1.TP33', BLACK);
  // Q1 leaves on the bottom side: the LED station stays in the bottom half (R8 C34–C38, LED anode A38).
  s.jumper('BB1.D26', 'BB1.D34', RED, 3).seat('bb-resistor', 'R8', '1k', 'BB1.C34');
  s.seat('bb-led', 'D1', 'Red', 'BB1.A38', 0, { leads: { '2': { x: 10, y: 40 } } });
  s.mountAll();
  s.probeV('U2.4', 'V(CLK)', BLUE).probeV('U3.2', 'V(Q̄)', PURPLE).probeI('D1', 'I(LED)', RED);
  return { file: '50-push-button-toggle-breadboard', doc: s.doc, expect: TOGGLE_EXPECT };
}

// ───────────── 7. Clock Frequency Divider (CD4013B + Zoolark) ─────────────

const DIV_ZOOLARK = { instrumentMode: 'oscilloscope', waveform: 'square', amplitude: '2', frequency: '1', frequencyUnit: 'kHz', dcOffset: '2', showValues: true } as const;
const DIV_TRAN: TranCheck[] = [
  { probe: 'CLK', measure: 'frequency', from: 0.002, text: '1.000 kHz' },
  { probe: 'Q1', measure: 'frequency', from: 0.002, text: '500.0 Hz' },
  { probe: 'Q2', measure: 'frequency', from: 0.002, text: '250.0 Hz' },
  { probe: 'Q1', measure: 'max', text: '4.998 V' },
];

function dividerSchem(): Example {
  const s = megoS(new Sheet(), 'PS1', 220, 300, 5, '+5V').setup({ ...TRAN, stop: 0.01 });
  s.place('cd4013', 'U2', 'CD4013B', 700, 300);
  powerS(s, 'U2', '14', '7', '+5V');
  gndSide(s, 'U2.6', -20);
  pinLabel(s, 'U2.5', -30, 'NQ1');
  pinLabel(s, 'U2.3', -30, 'CLK');
  gndSide(s, 'U2.4', -20);
  gndSide(s, 'U2.8', -20);
  pinLabel(s, 'U2.9', -30, 'NQ2');
  pinLabel(s, 'U2.11', -30, 'Q1');
  gndSide(s, 'U2.10', -20);
  pinLabel(s, 'U2.1', 30, 'Q1');
  pinLabel(s, 'U2.2', 30, 'NQ1');
  pinLabel(s, 'U2.13', 30, 'Q2');
  pinLabel(s, 'U2.12', 30, 'NQ2');
  decoupleS(s, 'C6', 860, 130, '+5V');
  zoolarkS(s, 1000, 300, DIV_ZOOLARK, 'CLK', 'Q1', 'Q2');
  s.probeV('U2.3', 'CLK', BLUE).probeV('U2.1', 'Q1', ORANGE).probeV('U2.13', 'Q2', PURPLE);
  return { file: '51-frequency-divider-schematic', doc: s.doc, expect: {}, tran: DIV_TRAN };
}

function dividerBoard(): Example {
  const s = boardB(new Sheet(), 'PS1', 5).setup({ ...TRAN, stop: 0.01 });
  // CD4013B, pin 1 in E21: bottom 21 Q1, 22 Q̄1, 23 CLOCK1, 24 RESET1, 25 DATA1, 26 SET1, 27 VSS;
  // top 21 VDD, 22 Q2, 23 Q̄2, 24 CLOCK2, 25 RESET2, 26 DATA2, 27 SET2.
  s.seat('bb-cd4013', 'U2', 'CD4013B', 'BB1.E21');
  decoupleB(s, 'C6', 29);
  s.jumper('BB1.J21', 'BB1.TN21', RED).jumper('BB1.A27', 'BB1.BP27', BLACK).jumper('BB1.A24', 'BB1.BP24', BLACK).jumper('BB1.A26', 'BB1.BP25', BLACK);
  // Q1 (bottom 21) → CLOCK2 (top 24) and Q2 (top 22) → the Zoolark lead cross the channel through
  // bridges in the free columns 18 and 19, so no wire runs over the chip.
  s.jumper('BB1.C22', 'BB1.C25', PURPLE, -8).jumper('BB1.I23', 'BB1.I26', PURPLE, 8);
  s.jumper('BB1.B18', 'BB1.B21', ORANGE, -4).jumper('BB1.F18', 'BB1.E18', ORANGE, 0).jumper('BB1.H18', 'BB1.H24', ORANGE, 6);
  s.jumper('BB1.G19', 'BB1.G22', PURPLE, 3).jumper('BB1.F19', 'BB1.E19', PURPLE, 0);
  s.jumper('BB1.J25', 'BB1.TP25', BLACK).jumper('BB1.J27', 'BB1.TP27', BLACK);
  s.place(ZOOLARK.id, 'Z1', 'Zoolark', 780, 520, 0, { config: DIV_ZOOLARK });
  s.jumper('Z1.wav', 'BB1.A23', YELLOW, 20).jumper('Z1.ch1', 'BB1.A21', '#f2c94c', 20).jumper('Z1.ch2', 'BB1.A19', '#27c7d9', 20).jumper('Z1.gnd', 'BB1.BP30', BLACK, -15);
  s.mountAll();
  s.probeV('U2.3', 'CLK', BLUE).probeV('U2.1', 'Q1', ORANGE).probeV('U2.13', 'Q2', PURPLE);
  return { file: '51-frequency-divider-breadboard', doc: s.doc, expect: {}, tran: DIV_TRAN };
}

// ───────────── 8. Schmitt Trigger Oscillator (CD4093B + Zoolark) ─────────────

const OSC_ZOOLARK = { instrumentMode: 'oscilloscope', waveform: 'sine', amplitude: '1', frequency: '1', frequencyUnit: 'kHz', dcOffset: '0', showValues: true } as const;
const OSC_TRAN: TranCheck[] = [
  { probe: 'OUT', measure: 'frequency', from: 0.002, text: '1.152 kHz' },
  { probe: 'V(C1)', measure: 'min', from: 0.002, text: '2.300 V' },
  { probe: 'V(C1)', measure: 'max', from: 0.002, text: '3.300 V' },
  { probe: 'OUT', measure: 'max', text: '4.991 V' },
];

function schmittSchem(): Example {
  const s = megoS(new Sheet(), 'PS1', 200, 300, 5, '+5V').setup({ ...TRAN, stop: 0.01 });
  const x = 700;
  const y = 330;
  s.place('cd4093', 'U2', 'CD4093B', x, y).place('resistor_us', 'R1', '100k', x, y - 190).place('capacitor', 'C1', '10n', x - 120, y - 30, V);
  powerS(s, 'U2', '14', '7', '+5V');
  s.wire('U2.1', { x: x - 80, y: y - 70 }).wire('U2.2', { x: x - 60, y: y - 50 }, { x: x - 60, y: y - 70 });
  s.wire('U2.3', { x: x + 60, y: y - 60 }, { x: x + 60, y: y - 190 }, 'R1.2').wire('R1.1', { x: x - 80, y: y - 190 }, { x: x - 80, y: y - 70 });
  s.wire({ x: x - 80, y: y - 70 }, { x: x - 120, y: y - 70 }, 'C1.1').gnd('C1.2');
  s.wire({ x: x - 120, y: y - 70 }, { x: x - 160, y: y - 70 }).label('CAP', x - 160, y - 70);
  s.wire({ x: x + 60, y: y - 60 }, { x: x + 90, y: y - 60 }).label('OUT', x + 90, y - 60);
  gndBus(s, ['U2.5', 'U2.6', 'U2.8', 'U2.9', 'U2.12', 'U2.13'], x - 60);
  decoupleS(s, 'C6', 860, 130, '+5V');
  zoolarkS(s, 1000, 300, OSC_ZOOLARK, null, 'CAP', 'OUT');
  s.probeV('U2.1', 'V(C1)', BLUE).probeV('U2.3', 'OUT', ORANGE);
  return { file: '52-schmitt-oscillator-schematic', doc: s.doc, expect: {}, tran: OSC_TRAN };
}

function schmittBoard(): Example {
  const s = boardB(new Sheet(), 'PS1', 5).setup({ ...TRAN, stop: 0.01 });
  // CD4093B, pin 1 in E21: bottom 21 A1, 22 B1, 23 Y1, 24 Y2, 25 A2, 26 B2, 27 VSS;
  // top 21 VDD, 22 B4, 23 A4, 24 Y4, 25 Y3, 26 B3, 27 A3.
  s.seat('bb-cd4093', 'U2', 'CD4093B', 'BB1.E21')
    .seat('bb-resistor', 'R1', '100k', 'BB1.D23', 180)
    .seat('bb-cap-ceramic', 'C1', '10n', 'BB1.A17');
  decoupleB(s, 'C6', 29);
  s.jumper('BB1.J21', 'BB1.TN21', RED).jumper('BB1.A27', 'BB1.BP27', BLACK);
  s.jumper('BB1.B21', 'BB1.B22', WHITE, 6).jumper('BB1.C19', 'BB1.C21', BLUE, -6).jumper('BB1.B17', 'BB1.BP17', BLACK);
  s.jumper('BB1.B25', 'BB1.B26', WHITE, 6).jumper('BB1.A25', 'BB1.BP25', BLACK);
  s.jumper('BB1.I22', 'BB1.I23', WHITE, 6).jumper('BB1.J22', 'BB1.TP22', BLACK).jumper('BB1.I26', 'BB1.I27', WHITE, 6).jumper('BB1.J27', 'BB1.TP27', BLACK);
  s.place(ZOOLARK.id, 'Z1', 'Zoolark', 780, 520, 0, { config: OSC_ZOOLARK });
  s.jumper('Z1.ch1', 'BB1.B19', '#f2c94c', 20).jumper('Z1.ch2', 'BB1.C23', '#27c7d9', 20).jumper('Z1.gnd', 'BB1.BP30', BLACK, -15);
  s.mountAll();
  s.probeV('U2.1', 'V(C1)', BLUE).probeV('U2.3', 'OUT', ORANGE);
  return { file: '52-schmitt-oscillator-breadboard', doc: s.doc, expect: {}, tran: OSC_TRAN };
}

// ───────────── 9 / 10. 74HC595 shift register (MEGO 5 V) ─────────────

/**
 * Controls on the left (schematic): DATA switch SW1 (throw 2 = +5V, throw 3 = GND), CLOCK button
 * S1 and LATCH button S2 with 10 kΩ pull-downs; memory version adds CLEAR S3 (pull-up, active
 * low) and the OUTPUT ENABLE switch SW2 (throw 2 = GND = enabled, throw 3 = +5V = off).
 */
function hc595S(s: Sheet, memory: boolean) {
  const X0 = 360;
  const sw = (ref: string, y: number, t2: 'net' | 'gnd', label: string) => {
    s.place('switch_spdt', ref, '', X0, y, 0, { mirror: true });
    if (t2 === 'net') {
      pinLabel(s, `${ref}.2`, -20, '+5V');
      gndSide(s, `${ref}.3`, -20);
    } else {
      gndSide(s, `${ref}.2`, -20);
      pinLabel(s, `${ref}.3`, -20, '+5V');
    }
    pinLabel(s, `${ref}.1`, 30, label);
  };
  const button = (ref: string, r: string, y: number, label: string, pullUp = false) => {
    s.place('pushbutton', ref, '', X0, y).place('resistor_us', r, '10k', X0 + 60, pullUp ? y - 50 : y + 50, V);
    if (pullUp) gndSide(s, `${ref}.1`, -20);
    else pinLabel(s, `${ref}.1`, -20, '+5V');
    s.wire(`${ref}.2`, { x: X0 + 60, y }, `${r}.${pullUp ? '2' : '1'}`);
    if (pullUp) s.wire(`${r}.1`, { x: X0 + 60, y: y - 100 }).label('+5V', X0 + 60, y - 100);
    else s.gnd(`${r}.2`);
    s.wire({ x: X0 + 60, y }, { x: X0 + 100, y }).label(label, X0 + 100, y);
  };
  sw('SW1', 120, 'net', 'DATA');
  button('S1', 'R1', 220, 'CLOCK');
  button('S2', 'R2', 380, 'LATCH');
  if (memory) {
    button('S3', 'R3', 620, 'CLEAR', true);
    sw('SW2', 720, 'gnd', 'OE');
  }
  const x = 760;
  const y = 330;
  s.place('hc595', 'U2', 'SN74HC595', x, y);
  powerS(s, 'U2', '16', '8', '+5V');
  pinLabel(s, 'U2.14', -40, 'DATA');
  pinLabel(s, 'U2.11', -40, 'CLOCK');
  pinLabel(s, 'U2.12', -40, 'LATCH');
  pinLabel(s, 'U2.10', -40, memory ? 'CLEAR' : '+5V');
  if (memory) pinLabel(s, 'U2.13', -40, 'OE');
  else gndSide(s, 'U2.13', -20);
  ledColumnsS(s, ['15', '1', '2', '3', '4', '5', '6', '7'].map((p) => `U2.${p}`), 860, 40, 4, 1, '470', ['Red'], 70);
  decoupleS(s, 'C1', 640, 150, '+5V');
  return s;
}

/**
 * Breadboard of hc595S. The SN74HC595 sits rotated 180° (pin 1 in F30, notch to the right), so its
 * control pins face the controls in the bottom half and its outputs face the LED stations on top:
 * bottom 23 QH′, 24 SRCLR, 25 SRCLK, 26 RCLK, 27 OE, 28 SER, 29 QA, 30 VCC; top 23 GND, 24 QH …
 * 30 QB. Controls left to right (the leftmost goes to the rightmost pin, so the row-D jumpers nest):
 * DATA slide switch G4 / G5 / G6 (left = +5V; common bridged F5 → E5), [OE slide switch G8 / G9 /
 * G10 (left = GND; bridge F9 → E9)], LATCH button E11 / E13, CLOCK button E15 / E17 (10 kΩ
 * pull-downs I13 / I17 → TP), [CLEAR button E19 / E21 to GND, pull-up J21 → TN]; buttons and
 * switches take their supply from the top rails; the control wires run straight, one row each.
 * QA lights D1 through a flat resistor C29 – C33;
 * QB … QH are LED stations at 36, 39 … 54. Every wire stays in one half and nothing crosses.
 */
function hc595B(s: Sheet, memory: boolean) {
  s.seat('bb-slide-switch', 'SW1', 'SPDT', 'BB1.G4')
    .seat('bb-button', 'S2', '', 'BB1.E11')
    .seat('bb-resistor', 'R2', '10k', 'BB1.I13', 90)
    .seat('bb-button', 'S1', '', 'BB1.E15')
    .seat('bb-resistor', 'R1', '10k', 'BB1.I17', 90)
    .seat('bb-hc595', 'U2', 'SN74HC595', 'BB1.F30', 180);
  decoupleB(s, 'C1', 31);
  s.jumper('BB1.J4', 'BB1.TN4', RED).jumper('BB1.J6', 'BB1.TP6', BLACK).jumper('BB1.F5', 'BB1.E5', YELLOW, 0);
  s.jumper('BB1.J11', 'BB1.TN11', RED).jumper('BB1.J15', 'BB1.TN15', RED);
  s.jumper('BB1.J23', 'BB1.TP23', BLACK).jumper('BB1.A30', 'BB1.BN30', RED);
  // Control wires run straight, one row each (outer = lower row), so none overlaps another.
  const row = (shift: string, mem: string) => (memory ? mem : shift);
  s.jumper(`BB1.${row('C', 'A')}5`, `BB1.${row('C', 'A')}28`, YELLOW, 0).jumper(`BB1.${row('B', 'C')}13`, `BB1.${row('B', 'C')}26`, GREEN, 0);
  s.jumper('BB1.D17', 'BB1.D25', BLUE, memory ? 4 : 0);
  if (memory) {
    s.seat('bb-slide-switch', 'SW2', 'SPDT', 'BB1.G8').seat('bb-button', 'S3', '', 'BB1.E19').seat('bb-resistor', 'R3', '10k', 'BB1.J21', 90);
    s.jumper('BB1.J8', 'BB1.TP9', BLACK).jumper('BB1.J10', 'BB1.TN10', RED).jumper('BB1.F9', 'BB1.E9', ORANGE, 0).jumper('BB1.B9', 'BB1.B27', ORANGE, 0);
    s.jumper('BB1.J19', 'BB1.TP19', BLACK).jumper('BB1.D21', 'BB1.D24', PURPLE, 0);
  } else {
    s.jumper('BB1.A24', 'BB1.BN24', RED).jumper('BB1.A27', 'BB1.BP27', BLACK);
  }
  s.seat('bb-resistor', 'R4', '470', 'BB1.C29').seat('bb-led', 'D1', 'Red', 'BB1.A33', 0, { leads: { '2': { x: 10, y: 40 } } });
  for (let k = 1; k < 8; k++) stationB(s, 33 + 3 * k, `R${4 + k}`, '470', `D${1 + k}`, 'Red').jumper(`BB1.I${31 - k}`, `BB1.J${33 + 3 * k}`, k % 2 ? YELLOW : BLUE, 2 + 2 * k);
  return s.mountAll();
}

const SHIFT_EXPECT: Record<string, string> = { 'V(DATA)': '5.000 V', 'I(QA)': '0 A', 'I(QH)': '0 A' };
const MEMORY_EXPECT: Record<string, string> = { 'V(DATA)': '5.000 V', 'I(QA)': '0 A', 'I(QH)': '0 A' };

function shiftSchem(): Example {
  const s = megoS(new Sheet(), 'PS1', 20, 460, 5, '+5V');
  hc595S(s, false).probeV('U2.14', 'V(DATA)', BLUE).probeI('D1', 'I(QA)', RED).probeI('D8', 'I(QH)', ORANGE);
  return { file: '53-shift-register-schematic', doc: s.doc, expect: SHIFT_EXPECT };
}

function shiftBoard(): Example {
  const s = boardB(new Sheet(), 'PS1', 5);
  hc595B(s, false).probeV('U2.14', 'V(DATA)', BLUE).probeI('D1', 'I(QA)', RED).probeI('D8', 'I(QH)', ORANGE);
  return { file: '53-shift-register-breadboard', doc: s.doc, expect: SHIFT_EXPECT };
}

function memorySchem(): Example {
  const s = megoS(new Sheet(), 'PS1', 20, 820, 5, '+5V');
  hc595S(s, true).probeV('U2.14', 'V(DATA)', BLUE).probeI('D1', 'I(QA)', RED).probeI('D8', 'I(QH)', ORANGE);
  return { file: '54-memory-register-schematic', doc: s.doc, expect: MEMORY_EXPECT };
}

function memoryBoard(): Example {
  const s = boardB(new Sheet(), 'PS1', 5);
  hc595B(s, true).probeV('U2.14', 'V(DATA)', BLUE).probeI('D1', 'I(QA)', RED).probeI('D8', 'I(QH)', ORANGE);
  return { file: '54-memory-register-breadboard', doc: s.doc, expect: MEMORY_EXPECT };
}

/** The ten examples by key (Example Library sources; files 45 … 54 in examples/v2). */
export function digitalParts(): Record<string, { schematic: Example; breadboard: Example }> {
  return {
    sequencer: { schematic: sequencerSchem(), breadboard: sequencerBoard() },
    chaser: { schematic: chaserSchem(), breadboard: chaserBoard() },
    traffic: { schematic: trafficSchem(), breadboard: trafficBoard() },
    pushCounter: { schematic: pushCounterSchem(), breadboard: pushCounterBoard() },
    autoCounter: { schematic: autoCounterSchem(), breadboard: autoCounterBoard() },
    toggle: { schematic: toggleSchem(), breadboard: toggleBoard() },
    clockDivider: { schematic: dividerSchem(), breadboard: dividerBoard() },
    schmitt: { schematic: schmittSchem(), breadboard: schmittBoard() },
    shift: { schematic: shiftSchem(), breadboard: shiftBoard() },
    memory: { schematic: memorySchem(), breadboard: memoryBoard() },
  };
}
