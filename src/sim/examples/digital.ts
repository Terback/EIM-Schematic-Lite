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
 * NE555 astable on BB1, pin 1 in E6 (columns 4 … 13; every jumper straight). Strips: bottom 6 GND,
 * 7 TRIG, 8 OUT, 9 RESET; top 6 VCC, 7 DIS, 8 THR, 9 CV. R1 stands from TN7 to J7 (VCC → DIS); R2
 * lies in row H from DIS to column 11; THR (G8 → G11), the channel jumper F11 → E11 and TRIG (D7 → D11)
 * close the timing node. C1 stands on A7 (+, TRIG) / A6 (−, GND) with its can over the bottom rails,
 * so the chip's GND reaches BP4 through C6 → C4. C2 (CV) stands above row J with its second lead in
 * TP10; the decoupling capacitor sits on TN11 / TP13. OUT is column 8, rows A–C.
 */
function astableB(s: Sheet, r1: string, r2: string, c1: string) {
  s.seat('bb-ne555', 'U1', 'NE555', 'BB1.E6')
    .seat('bb-resistor', 'R1', r1, 'BB1.J7', 90)
    .seat('bb-resistor', 'R2', r2, 'BB1.H7')
    .seat('bb-cap-electrolytic', 'C1', c1, 'BB1.A7', 180)
    .seat('bb-cap-ceramic', 'C2', '10n', 'BB1.J9', 0, { leads: { '2': { x: 0, y: -30 } } });
  decoupleB(s, 'C4', 11);
  s.jumper('BB1.J6', 'BB1.TN6', RED, 0).jumper('BB1.A9', 'BB1.BN9', RED, 0);
  s.jumper('BB1.C6', 'BB1.C4', BLACK, 0).jumper('BB1.A4', 'BB1.BP4', BLACK, 0);
  s.jumper('BB1.G8', 'BB1.G11', YELLOW, 0).jumper('BB1.F11', 'BB1.E11', YELLOW, 0).jumper('BB1.D7', 'BB1.D11', YELLOW, 0);
  return s;
}

/**
 * LED station fed from bottom strip `c` (the golden layout's LED pattern): resistor in row B from
 * B(c) to B(c + 4), LED anode C(c + 4) / cathode C(c + 5) with the dome over the channel, black drop
 * A(c + 5) → BP(c + 5). Uses bottom strips c, c + 4, c + 5; the next station starts at c + 6.
 */
function stationB(s: Sheet, c: number, r: string, rv: string, d: string, colour: 'Red' | 'Yellow' | 'Green') {
  const patch = colour === 'Green' ? { color: GREEN_LED } : colour === 'Yellow' ? { color: YELLOW_LED } : {};
  s.seat('bb-resistor', r, rv, `BB1.B${c}`).seat('bb-led', d, colour, `BB1.C${c + 4}`, 0, patch);
  return s.jumper(`BB1.A${c + 5}`, `BB1.BP${c + 5}`, BLACK, 0);
}

/** Saved probe tag offsets (world units from the default place), so tags sit in free space. */
function tags(s: Sheet, offsets: Record<string, [number, number]>) {
  s.doc = { ...s.doc, probes: (s.doc.probes ?? []).map((p) => (p.label && offsets[p.label] ? { ...p, tagOffset: { x: offsets[p.label][0], y: offsets[p.label][1] } } : p)) };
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
  astableB(s, '10k', '68k', '4.7u');
  // CD4017B turned 180° (pin 1 in F22) so VSS meets TP and VDD meets BN with short drops. Strips:
  // top 15 VSS, 16 Q3, 17 Q7, 18 Q6, 19 Q2, 20 Q0, 21 Q1, 22 Q5; bottom 15 Q8, 16 Q4, 17 Q9, 18 CO,
  // 19 INHIBIT, 20 CLOCK, 21 RESET, 22 VDD.
  s.seat('bb-cd4017', 'U2', 'CD4017B', 'BB1.F22', 180);
  decoupleB(s, 'C3', 16);
  s.jumper('BB1.J15', 'BB1.TP15', BLACK, 0).jumper('BB1.A22', 'BB1.BN22', RED, 0).jumper('BB1.A19', 'BB1.BP19', BLACK, 0);
  s.jumper('BB1.B8', 'BB1.B20', ORANGE, 0); // 555 OUT → CLOCK
  s.jumper('BB1.G16', 'BB1.G14', PURPLE, 0).jumper('BB1.F14', 'BB1.E14', PURPLE, 0).jumper('BB1.D14', 'BB1.D21', PURPLE, 0); // Q3 → RESET
  // Q0 / Q1 / Q2 run right in rows G / H / J and cross the channel into the stations at 24 / 31 / 38.
  s.jumper('BB1.G20', 'BB1.G24', RED, 0).jumper('BB1.F24', 'BB1.E24', RED, 0);
  s.jumper('BB1.H21', 'BB1.H31', YELLOW, 0).jumper('BB1.F31', 'BB1.E31', YELLOW, 0);
  s.jumper('BB1.J19', 'BB1.J38', GREEN, 0).jumper('BB1.F38', 'BB1.E38', GREEN, 0);
  stationB(s, 24, 'R3', '1k', 'D1', 'Red');
  stationB(s, 31, 'R4', '1k', 'D2', 'Yellow');
  stationB(s, 38, 'R5', '1k', 'D3', 'Green');
  s.mountAll();
  s.probeV('U1.3', 'CLK', BLUE).probeI('D1', 'I(red)', RED).probeI('D2', 'I(yellow)', YELLOW).probeI('D3', 'I(green)', GREEN);
  tags(s, { CLK: [70, -70], 'I(red)': [0, -50], 'I(yellow)': [0, -20] });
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
 * Jumper that leaves `from` (a row-J hole) straight up into the free strip between row J and the
 * top rail, runs along it `dy` world units above row J and drops straight into `to` (row J): the
 * way to pass a part that fills the rows of its columns (the seven-segment display).
 */
function gapJumper(s: Sheet, from: string, to: string, dy: number, color: string) {
  const a = s.p(from);
  const b = s.p(to);
  const y = a.y - dy;
  const w = { id: `jw-${s.doc.wires.length + 1}`, a, b, color, style: 'jumper' as const, route: 'angled' as const, via: [{ x: a.x, y }, { x: b.x, y }] };
  s.doc = { ...s.doc, wires: [...s.doc.wires, w] };
  return s;
}

/**
 * CD4026B (U3, pin 1 in E27) driving the display DS1 (pin 1 in C49: top g 49, f 50, K 51, a 52, b 53;
 * bottom e 49, d 50, K 51, c 52, dp 53) through R10 … R16. U3 strips: bottom 27 CLOCK, 28 INHIBIT,
 * 29 DEI, 30 DEO, 31 CO, 32 f, 33 g, 34 VSS; top 27 VDD, 28 RESET, 29 ungated c, 30 c, 31 b, 32 e,
 * 33 a, 34 d. The display fills rows C … G of its columns, so each of its strips can only be entered
 * in rows A / B or H / I / J, and only five segments fit from the chip side. d / e / f / g change
 * side through resistors standing across the channel (38 / 40 / 42 / 44), a lies in row G
 * (33 → 37) and runs in row J; b and c leave the chip straight up, pass the display in the free strip
 * above row J and come back from the right: R11 lies in row H (pin 1 at 57, so I(b) reads positive), R12 stands at 59 and returns
 * in row B. Every jumper is straight; nothing crosses or covers a part. CLOCK = bottom strip 27.
 */
function counterDisplayB(s: Sheet) {
  s.seat('bb-cd4026', 'U3', 'CD4026B', 'BB1.E27').seat('bb-seg7-cc', 'DS1', 'SC56-11EWA', 'BB1.C49');
  decoupleB(s, 'C6', 33);
  s.jumper('BB1.J27', 'BB1.TN27', RED, 0).jumper('BB1.J28', 'BB1.TP28', BLACK, 0);
  s.jumper('BB1.A28', 'BB1.BP28', BLACK, 0).jumper('BB1.A29', 'BB1.BN29', RED, 0).jumper('BB1.A34', 'BB1.BP34', BLACK, 0);
  s.seat('bb-resistor', 'R10', '1k', 'BB1.G33')
    .seat('bb-resistor', 'R11', '1k', 'BB1.H57', 180)
    .seat('bb-resistor', 'R12', '1k', 'BB1.E59', 90)
    .seat('bb-resistor', 'R13', '1k', 'BB1.E38', 90)
    .seat('bb-resistor', 'R14', '1k', 'BB1.E40', 90)
    .seat('bb-resistor', 'R15', '1k', 'BB1.E42', 90)
    .seat('bb-resistor', 'R16', '1k', 'BB1.E44', 90);
  s.jumper('BB1.J37', 'BB1.J52', GREEN, 0); // a
  gapJumper(s, 'BB1.J31', 'BB1.J57', 10, GREEN); // b
  gapJumper(s, 'BB1.J30', 'BB1.J59', 20, ORANGE).jumper('BB1.B59', 'BB1.B52', ORANGE, 0); // c
  s.jumper('BB1.I34', 'BB1.I38', ORANGE, 0).jumper('BB1.A38', 'BB1.A50', ORANGE, 0); // d
  s.jumper('BB1.H32', 'BB1.H40', ORANGE, 0).jumper('BB1.B40', 'BB1.B49', ORANGE, 0); // e
  s.jumper('BB1.D32', 'BB1.D42', GREEN, 0).jumper('BB1.I42', 'BB1.I50', GREEN, 0); // f
  s.jumper('BB1.C33', 'BB1.C44', GREEN, 0).jumper('BB1.H44', 'BB1.H49', GREEN, 0); // g
  return s.jumper('BB1.A51', 'BB1.BP51', BLACK, 0);
}

/**
 * Push button S1 (E4 / E6, + from TN4) with RC debounce into CD4093B U2 (pin 1 in E16), as
 * debounceS: R6 10 kΩ lies in row C from the button (strip 6) to X = strip 10; C5 1 µF stands on
 * A10 (+) / A9 (−, to GND through B9 → B7 → BP7) with its can over the rails; R7 100 kΩ stands
 * across the channel (E10 – G10, top 10 → TP). U2 strips: bottom 16 A1, 17 B1, 18 Y1, 19 Y2, 20 A2,
 * 21 B2, 22 VSS; top 16 VDD, 17 B4, 18 A4, 19 Y4, 20 Y3, 21 B3, 22 A3 (unused inputs straight to TP).
 * The clean output Y2 is bottom strip 19 (row D free).
 */
function debounceB(s: Sheet) {
  s.seat('bb-button', 'S1', '', 'BB1.E4')
    .seat('bb-resistor', 'R6', '10k', 'BB1.C6')
    .seat('bb-cap-electrolytic', 'C5', '1u', 'BB1.A10', 180)
    .seat('bb-resistor', 'R7', '100k', 'BB1.E10', 90)
    .seat('bb-cd4093', 'U2', 'CD4093B', 'BB1.E16');
  decoupleB(s, 'C4', 13);
  s.jumper('BB1.J4', 'BB1.TN4', RED, 0).jumper('BB1.B9', 'BB1.B7', BLACK, 0).jumper('BB1.A7', 'BB1.BP7', BLACK, 0).jumper('BB1.J10', 'BB1.TP10', BLACK, 0);
  s.jumper('BB1.D10', 'BB1.D16', PURPLE, 0).jumper('BB1.B16', 'BB1.B17', PURPLE, 0);
  s.jumper('BB1.C18', 'BB1.C21', PURPLE, 0).jumper('BB1.B20', 'BB1.B21', PURPLE, 0);
  s.jumper('BB1.J16', 'BB1.TN16', RED, 0).jumper('BB1.A22', 'BB1.BP22', BLACK, 0);
  return s.jumper('BB1.J17', 'BB1.TP17', BLACK, 0).jumper('BB1.J18', 'BB1.TP18', BLACK, 0).jumper('BB1.J21', 'BB1.TP21', BLACK, 0).jumper('BB1.J22', 'BB1.TP22', BLACK, 0);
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

/**
 * Compact LED station for the ten-LED chaser: the resistor stands across the channel (E(c) – G(c)),
 * the LED lies flat on the board with its cathode leg bent straight into the nearest GND rail.
 * Top station: anode J(c), cathode leg into TP(c), body over J(c − 4 … c − 1) (`right`: J(c + 1 … c + 4)),
 * fed through bottom strip c. Bottom station: anode A(c), cathode leg into BP(c), body over
 * A(c + 1 … c + 4), fed through top strip c.
 */
function lyingTopB(s: Sheet, c: number, r: string, d: string, right = false) {
  s.seat('bb-resistor', r, '1k', `BB1.E${c}`, 90);
  return s.seat('bb-led', d, 'Red', `BB1.J${c}`, right ? 270 : 90, { ...(right ? { mirror: true } : {}), leads: { '2': { x: 30, y: 0 } } });
}
function lyingBottomB(s: Sheet, c: number, r: string, d: string) {
  s.seat('bb-resistor', r, '1k', `BB1.E${c}`, 90);
  return s.seat('bb-led', d, 'Red', `BB1.A${c}`, 270, { leads: { '2': { x: 40, y: 0 } } });
}

function chaserBoard(): Example {
  const s = boardB(new Sheet(), 'PS1', 9).setup({ ...TRAN, stop: 5 });
  astableB(s, '1k', '33k', '4.7u');
  // CD4017B, pin 1 in E36: bottom 36 Q5, 37 Q1, 38 Q0, 39 Q2, 40 Q6, 41 Q7, 42 Q3, 43 VSS;
  // top 36 VDD, 37 RESET, 38 CLOCK, 39 INHIBIT, 40 CO, 41 Q9, 42 Q4, 43 Q8.
  s.seat('bb-cd4017', 'U2', 'CD4017B', 'BB1.E36');
  decoupleB(s, 'C3', 40);
  s.jumper('BB1.J36', 'BB1.TN36', RED, 0).jumper('BB1.J37', 'BB1.TP37', BLACK, 0).jumper('BB1.J39', 'BB1.TP39', BLACK, 0).jumper('BB1.A43', 'BB1.BP43', BLACK, 0);
  // 555 OUT (bottom 8) crosses the channel at column 14 and runs in row H to CLOCK.
  s.jumper('BB1.B8', 'BB1.B14', ORANGE, 0).jumper('BB1.E14', 'BB1.F14', ORANGE, 0).jumper('BB1.H14', 'BB1.H38', ORANGE, 0);
  // The CD4017B's pins decide where each LED can go without a crossing: Q0 / Q1 / Q2 / Q5 leave
  // on the left (bottom rows D / C / A / B to top stations 17 / 22 / 27 / 33); Q3 / Q6 / Q7 leave on the
  // right in rows B / C / D to top stations 47 / 53 / 59; Q4 / Q8 / Q9 run in rows J / I / H to
  // bottom stations 45 / 51 / 57.
  lyingTopB(s, 17, 'R3', 'D1').jumper('BB1.D38', 'BB1.D17', BLUE, 0);
  lyingTopB(s, 22, 'R4', 'D2').jumper('BB1.C37', 'BB1.C22', YELLOW, 0);
  lyingTopB(s, 27, 'R5', 'D3').jumper('BB1.A39', 'BB1.A27', BLUE, 0);
  lyingTopB(s, 33, 'R8', 'D6').jumper('BB1.B36', 'BB1.B33', YELLOW, 0);
  lyingTopB(s, 47, 'R6', 'D4', true).jumper('BB1.B42', 'BB1.B47', BLUE, 0);
  lyingTopB(s, 53, 'R9', 'D7', true).jumper('BB1.C40', 'BB1.C53', YELLOW, 0);
  lyingTopB(s, 59, 'R10', 'D8', true).jumper('BB1.D41', 'BB1.D59', BLUE, 0);
  lyingBottomB(s, 45, 'R7', 'D5').jumper('BB1.J42', 'BB1.J45', YELLOW, 0);
  lyingBottomB(s, 51, 'R11', 'D9').jumper('BB1.I43', 'BB1.I51', BLUE, 0);
  lyingBottomB(s, 57, 'R12', 'D10').jumper('BB1.H41', 'BB1.H57', YELLOW, 0);
  s.mountAll();
  s.probeV('U1.3', 'CLK', BLUE).probeV('U2.12', 'CARRY', PURPLE).probeI('D1', 'I(D1)', RED).probeI('D10', 'I(D10)', ORANGE);
  tags(s, { CLK: [40, 120], CARRY: [20, -70] });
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

/**
 * LED station in the top half (the golden station mirrored): resistor in row H from H(c) to H(c + 4),
 * LED anode G(c + 4) / cathode G(c + 5) with the dome down over the channel, black drop
 * J(c + 5) → TP(c + 5). Fed through top strip c.
 */
function stationTopB(s: Sheet, c: number, r: string, rv: string, d: string, colour: 'Red' | 'Yellow' | 'Green') {
  s.seat('bb-resistor', r, rv, `BB1.H${c}`).seat('bb-led', d, colour, `BB1.G${c + 4}`, 180, { mirror: true, ...ledPatch(colour) });
  return s.jumper(`BB1.J${c + 5}`, `BB1.TP${c + 5}`, BLACK, 0);
}

function trafficBoard(): Example {
  const s = boardB(new Sheet(), 'PS1', 9).setup({ ...TRAN, stop: 6 });
  astableB(s, '10k', '68k', '4.7u');
  // CD4017B, pin 1 in E30: bottom 30 Q5, 31 Q1, 32 Q0, 33 Q2, 34 Q6, 35 Q7, 36 Q3, 37 VSS;
  // top 30 VDD, 31 RESET, 32 CLOCK, 33 INHIBIT, 34 CO, 35 Q9, 36 Q4, 37 Q8.
  s.seat('bb-cd4017', 'U2', 'CD4017B', 'BB1.E30');
  decoupleB(s, 'C3', 21);
  s.jumper('BB1.J30', 'BB1.TN30', RED, 0).jumper('BB1.J31', 'BB1.TP31', BLACK, 0).jumper('BB1.J33', 'BB1.TP33', BLACK, 0).jumper('BB1.A37', 'BB1.BP37', BLACK, 0);
  // 555 OUT (bottom 8) crosses the channel at column 14 and runs in row H to CLOCK.
  s.jumper('BB1.B8', 'BB1.B14', ORANGE, 0).jumper('BB1.E14', 'BB1.F14', ORANGE, 0).jumper('BB1.H14', 'BB1.H32', ORANGE, 0);
  // CARRY OUT (red) and Q9 (yellow) run left in rows G / I and cross the channel into the golden
  // stations at 24 / 17.
  s.jumper('BB1.G34', 'BB1.G24', RED, 0).jumper('BB1.F24', 'BB1.E24', RED, 0);
  s.jumper('BB1.I35', 'BB1.I17', YELLOW, 0).jumper('BB1.F17', 'BB1.E17', YELLOW, 0);
  stationB(s, 24, 'R3', '1k', 'D1', 'Red');
  stationB(s, 17, 'R4', '1k', 'D2', 'Yellow');
  // Green = diode OR of Q5 … Q8 (D7 … D4, as in the schematic). Q8 (top 37) lies in row H into top
  // strip 41; Q5 / Q6 / Q7 run right in rows D / C / B to diodes standing across the channel at
  // 41 / 43 / 46 (anode bottom, cathode top). The cathode strips 41 / 43 / 46 are bridged in rows J / I.
  s.seat('bb-diode', 'D4', '1N4148', 'BB1.H37');
  s.seat('bb-diode', 'D7', '1N4148', 'BB1.E41', 90).jumper('BB1.D30', 'BB1.D41', BLUE, 0);
  s.seat('bb-diode', 'D6', '1N4148', 'BB1.E43', 90).jumper('BB1.C34', 'BB1.C43', BLUE, 0);
  s.seat('bb-diode', 'D5', '1N4148', 'BB1.E46', 90).jumper('BB1.B35', 'BB1.B46', BLUE, 0);
  s.jumper('BB1.J41', 'BB1.J43', GREEN, 0).jumper('BB1.I43', 'BB1.I46', GREEN, 0);
  stationTopB(s, 46, 'R5', '1k', 'D3', 'Green');
  s.mountAll();
  s.probeV('U1.3', 'CLK', BLUE).probeI('D1', 'I(red)', RED).probeI('D2', 'I(yellow)', YELLOW).probeI('D3', 'I(green)', GREEN);
  tags(s, { CLK: [40, -60], 'I(red)': [0, -80], 'I(yellow)': [0, -100] });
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
  s.jumper('BB1.D19', 'BB1.D27', BLUE, 0).mountAll();
  s.probeI('R10', 'I(a)', RED).probeI('R11', 'I(b)', BLUE).probeI('R16', 'I(g)', ORANGE);
  tags(s, { 'I(a)': [0, -40], 'I(b)': [20, 0], 'I(g)': [40, -50] });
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
  astableB(s, '10k', '68k', '2.2u');
  counterDisplayB(s);
  s.jumper('BB1.B8', 'BB1.B27', ORANGE, 0).mountAll();
  s.probeV('U1.3', 'CLK', BLUE).probeV('U3.5', 'CARRY', PURPLE).probeI('R10', 'I(a)', RED).probeI('R16', 'I(g)', ORANGE);
  tags(s, { CLK: [30, 0], CARRY: [40, -110], 'I(a)': [0, -40], 'I(g)': [40, -50] });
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
  // CD4013B, pin 1 in E25: bottom 25 Q1, 26 Q̄1, 27 CLOCK1, 28 RESET1, 29 DATA1, 30 SET1, 31 VSS;
  // top 25 VDD, 26 Q2, 27 Q̄2, 28 CLOCK2, 29 RESET2, 30 DATA2, 31 SET2 (flip-flop 2 unused: inputs to TP).
  s.seat('bb-cd4013', 'U3', 'CD4013B', 'BB1.E25');
  decoupleB(s, 'C6', 33);
  s.jumper('BB1.J25', 'BB1.TN25', RED, 0).jumper('BB1.A28', 'BB1.BP28', BLACK, 0).jumper('BB1.A30', 'BB1.BP30', BLACK, 0).jumper('BB1.A31', 'BB1.BP31', BLACK, 0);
  s.jumper('BB1.J28', 'BB1.TP28', BLACK, 0).jumper('BB1.J29', 'BB1.TP29', BLACK, 0).jumper('BB1.J30', 'BB1.TP30', BLACK, 0).jumper('BB1.J31', 'BB1.TP31', BLACK, 0);
  s.jumper('BB1.D19', 'BB1.D27', BLUE, 0); // Y2 → CLOCK1
  s.jumper('BB1.C26', 'BB1.C29', ORANGE, 0); // Q̄1 → DATA1
  // Q1 runs right in row B to the LED station: R8 in row C (34 → 38), LED anode D38 / cathode D39 with
  // the dome over the channel, black drop A39 → BP39.
  s.jumper('BB1.B25', 'BB1.B34', RED, 0).seat('bb-resistor', 'R8', '1k', 'BB1.C34').seat('bb-led', 'D1', 'Red', 'BB1.D38');
  s.jumper('BB1.A39', 'BB1.BP39', BLACK, 0);
  s.mountAll();
  s.probeV('U2.4', 'V(CLK)', BLUE).probeV('U3.2', 'V(Q̄)', PURPLE).probeI('D1', 'I(LED)', RED);
  tags(s, { 'V(CLK)': [-50, -30], 'V(Q̄)': [0, -30] });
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

/** Zoolark Z1 below BB1 with its header (WAV / CH1 / CH2 column) straight under `hole`. */
function zoolarkB(s: Sheet, hole: string, cfg: object) {
  const h = s.p(hole);
  return s.place(ZOOLARK.id, 'Z1', 'Zoolark', h.x - 70, h.y + 170, 0, { config: cfg });
}

function dividerBoard(): Example {
  const s = boardB(new Sheet(), 'PS1', 5).setup({ ...TRAN, stop: 0.01 });
  // CD4013B, pin 1 in E25: bottom 25 Q1, 26 Q̄1, 27 CLOCK1, 28 RESET1, 29 DATA1, 30 SET1, 31 VSS;
  // top 25 VDD, 26 Q2, 27 Q̄2, 28 CLOCK2, 29 RESET2, 30 DATA2, 31 SET2.
  s.seat('bb-cd4013', 'U2', 'CD4013B', 'BB1.E25');
  decoupleB(s, 'C6', 33);
  s.jumper('BB1.J25', 'BB1.TN25', RED, 0).jumper('BB1.J29', 'BB1.TP29', BLACK, 0).jumper('BB1.J31', 'BB1.TP31', BLACK, 0);
  s.jumper('BB1.A28', 'BB1.BP28', BLACK, 0).jumper('BB1.A30', 'BB1.BP30', BLACK, 0).jumper('BB1.A31', 'BB1.BP31', BLACK, 0);
  s.jumper('BB1.C26', 'BB1.C29', PURPLE, 0).jumper('BB1.H27', 'BB1.H30', PURPLE, 0); // Q̄ → D (both stages)
  // Q1 (bottom 25) crosses the channel at column 22 to CLOCK2; Q2 (top 26) comes down at column 20 for CH2.
  s.jumper('BB1.D25', 'BB1.D22', ORANGE, 0).jumper('BB1.E22', 'BB1.F22', ORANGE, 0).jumper('BB1.G22', 'BB1.G28', ORANGE, 0);
  s.jumper('BB1.I26', 'BB1.I20', BLUE, 0).jumper('BB1.F20', 'BB1.E20', BLUE, 0);
  zoolarkB(s, 'BB1.A27', DIV_ZOOLARK);
  s.jumper('Z1.wav', 'BB1.A27', YELLOW, 0).jumper('Z1.ch1', 'BB1.A25', '#f2c94c', 0).jumper('Z1.ch2', 'BB1.A20', '#27c7d9', 0).jumper('Z1.gnd', 'BB1.BP33', BLACK, 0);
  s.mountAll();
  s.probeV('U2.3', 'CLK', BLUE).probeV('U2.1', 'Q1', ORANGE).probeV('U2.13', 'Q2', PURPLE);
  tags(s, { CLK: [40, 0], Q1: [50, -30], Q2: [50, -30] });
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
  // CD4093B, pin 1 in E23: bottom 23 A1, 24 B1, 25 Y1, 26 Y2, 27 A2, 28 B2, 29 VSS;
  // top 23 VDD, 24 B4, 25 A4, 26 Y4, 27 Y3, 28 B3, 29 A3 (gates 2 … 4 unused: inputs straight to the rails).
  // R1 lies in row B from OUT (25) to strip 21; CAP = strips 21 / 23 / 24; C1 stands on D19 (GND) / D21.
  s.seat('bb-cd4093', 'U2', 'CD4093B', 'BB1.E23')
    .seat('bb-resistor', 'R1', '100k', 'BB1.B25', 180)
    .seat('bb-cap-ceramic', 'C1', '10n', 'BB1.D19');
  decoupleB(s, 'C6', 19);
  s.jumper('BB1.J23', 'BB1.TN23', RED, 0).jumper('BB1.J24', 'BB1.TP24', BLACK, 0).jumper('BB1.J25', 'BB1.TP25', BLACK, 0).jumper('BB1.J28', 'BB1.TP28', BLACK, 0).jumper('BB1.J29', 'BB1.TP29', BLACK, 0);
  s.jumper('BB1.A27', 'BB1.BP27', BLACK, 0).jumper('BB1.A28', 'BB1.BP28', BLACK, 0).jumper('BB1.A29', 'BB1.BP29', BLACK, 0).jumper('BB1.A19', 'BB1.BP19', BLACK, 0);
  s.jumper('BB1.C21', 'BB1.C23', BLUE, 0).jumper('BB1.D23', 'BB1.D24', BLUE, 0);
  // Zoolark's header sits under column 20: CH1 (CAP) and CH2 (OUT) fan out to the right, GND to BP31.
  zoolarkB(s, 'BB1.A20', OSC_ZOOLARK);
  s.jumper('Z1.ch1', 'BB1.A21', '#f2c94c', 0).jumper('Z1.ch2', 'BB1.A25', '#27c7d9', 0).jumper('Z1.gnd', 'BB1.BP31', BLACK, 0);
  s.mountAll();
  s.probeV('U2.1', 'V(C1)', BLUE).probeV('U2.3', 'OUT', ORANGE);
  tags(s, { 'V(C1)': [0, -30], OUT: [40, 0] });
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
/**
 * Lying LED station in the bottom half, fed from top strip `c`: the resistor crosses the channel
 * (`short` = D(c) – F(c), leaving rows G … J of strip c free for passing lanes; else E(c) – G(c)), the LED
 * lies on row A with its anode in A(c), its body over A(c + 1 … c + 4) (`left`: A(c − 4 … c − 1)) and its
 * cathode leg bent straight into BP(c).
 */
function lyingLowB(s: Sheet, c: number, r: string, rv: string, d: string, opts: { short?: boolean; left?: boolean } = {}) {
  s.seat('bb-resistor', r, rv, `BB1.${opts.short ? 'D' : 'E'}${c}`, 90);
  return s.seat('bb-led', d, 'Red', `BB1.A${c}`, opts.left ? 90 : 270, { ...(opts.left ? { mirror: true } : {}), leads: { '2': { x: 40, y: 0 } } });
}

/**
 * Breadboard of the memory version (CLEAR and OUTPUT ENABLE added). The SN74HC595 sits turned 180°
 * with pin 1 in F41: bottom 34 QH′, 35 SRCLR, 36 SRCLK, 37 RCLK, 38 OE, 39 SER, 40 QA, 41 VCC; top 34 GND,
 * 35 QH … 41 QB. Controls, left to right: CLOCK S1 (E19 / E21, pull-down R1 A19 → BP19), LATCH S2
 * (E22 / E24, pull-down R2 A24 → BP24), DATA SW1 (D25 / D26 / D27), CLEAR S3 (E28 / E30, to GND on 28,
 * pull-up R3 J30 → TN30), OE SW2 (A31 / A32 / A33). The switches' outer pins bridge up to the top rails,
 * so the strip between row A and the bottom rail is free from column 25 on: DATA and CLEAR reach SER and
 * SRCLR through it (nested), CLOCK / LATCH / OE run straight in rows B / C / D.
 */
function hc595MemB(s: Sheet) {
  s.seat('bb-hc595', 'U2', 'SN74HC595', 'BB1.F41', 180);
  decoupleB(s, 'C1', 39);
  s.jumper('BB1.J34', 'BB1.TP34', BLACK, 0).jumper('BB1.A41', 'BB1.BN41', RED, 0);
  s.seat('bb-button', 'S1', '', 'BB1.E19').seat('bb-resistor', 'R1', '10k', 'BB1.A19', 270).jumper('BB1.J21', 'BB1.TN21', RED, 0);
  s.seat('bb-button', 'S2', '', 'BB1.E22').seat('bb-resistor', 'R2', '10k', 'BB1.A24', 270).jumper('BB1.J22', 'BB1.TN22', RED, 0);
  s.seat('bb-slide-switch', 'SW1', 'SPDT', 'BB1.D25');
  s.jumper('BB1.E25', 'BB1.F25', RED, 0).jumper('BB1.J25', 'BB1.TN25', RED, 0).jumper('BB1.E27', 'BB1.F27', BLACK, 0).jumper('BB1.J27', 'BB1.TP27', BLACK, 0);
  s.seat('bb-button', 'S3', '', 'BB1.E28').seat('bb-resistor', 'R3', '10k', 'BB1.J30', 90).jumper('BB1.J28', 'BB1.TP28', BLACK, 0);
  s.seat('bb-slide-switch', 'SW2', 'SPDT', 'BB1.A31');
  s.jumper('BB1.E31', 'BB1.F31', BLACK, 0).jumper('BB1.J31', 'BB1.TP31', BLACK, 0).jumper('BB1.E33', 'BB1.F33', RED, 0).jumper('BB1.J33', 'BB1.TN33', RED, 0);
  s.jumper('BB1.B19', 'BB1.B36', GREEN, 0).jumper('BB1.C24', 'BB1.C37', BLUE, 0).jumper('BB1.D32', 'BB1.D38', ORANGE, 0);
  gapJumper(s, 'BB1.A26', 'BB1.A39', -20, YELLOW);
  gapJumper(s, 'BB1.A30', 'BB1.A35', -10, PURPLE);
  // QA (bottom 40) runs in row C to the station at 61 (LED on row J, body left, cathode into TP61).
  s.seat('bb-resistor', 'R4', '470', 'BB1.E61', 90).seat('bb-led', 'D1', 'Red', 'BB1.J61', 90, { leads: { '2': { x: 30, y: 0 } } });
  s.jumper('BB1.C40', 'BB1.C61', PURPLE, 0);
  lyingLowB(s, 43, 'R5', '470', 'D2', { short: true }).jumper('BB1.J41', 'BB1.J43', ORANGE, 0);
  lyingLowB(s, 48, 'R6', '470', 'D3', { short: true }).jumper('BB1.I40', 'BB1.I48', BLUE, 0);
  lyingLowB(s, 53, 'R7', '470', 'D4', { short: true }).jumper('BB1.H39', 'BB1.H53', ORANGE, 0);
  lyingLowB(s, 59, 'R8', '470', 'D5', { short: true }).jumper('BB1.G38', 'BB1.G59', BLUE, 0);
  lyingLowB(s, 18, 'R9', '470', 'D6', { short: true, left: true }).jumper('BB1.I37', 'BB1.I18', ORANGE, 0);
  lyingLowB(s, 9, 'R10', '470', 'D7', { short: true }).jumper('BB1.H36', 'BB1.H9', BLUE, 0);
  lyingLowB(s, 4, 'R11', '470', 'D8', { short: true }).jumper('BB1.G35', 'BB1.G4', ORANGE, 0);
  return s.mountAll();
}

function hc595B(s: Sheet, memory: boolean) {
  if (memory) return hc595MemB(s);
  // SN74HC595 turned 180° (pin 1 in F37): bottom 30 QH′, 31 SRCLR, 32 SRCLK, 33 RCLK, 34 OE, 35 SER,
  // 36 QA, 37 VCC; top 30 GND, 31 QH, 32 QG, 33 QF, 34 QE, 35 QD, 36 QC, 37 QB.
  s.seat('bb-hc595', 'U2', 'SN74HC595', 'BB1.F37', 180);
  decoupleB(s, 'C1', 39);
  s.jumper('BB1.J30', 'BB1.TP30', BLACK, 0).jumper('BB1.A37', 'BB1.BN37', RED, 0);
  s.jumper('BB1.A31', 'BB1.BN31', RED, 0).jumper('BB1.A34', 'BB1.BP34', BLACK, 0); // SRCLR high, OE low
  // Controls, left to right: CLOCK button S1 (E19 / E21, + on 21, 10 kΩ pull-down R1 from A19 into BP19),
  // DATA slide switch SW1 (C22 / C23 / C24: left = +5V, common 23, right = GND), LATCH button S2
  // (E25 / E27, + on 25, pull-down R2 from A27). Each control wire runs straight in its own row.
  s.seat('bb-button', 'S1', '', 'BB1.E19').seat('bb-resistor', 'R1', '10k', 'BB1.A19', 270);
  s.seat('bb-slide-switch', 'SW1', 'SPDT', 'BB1.C22');
  s.seat('bb-button', 'S2', '', 'BB1.E25').seat('bb-resistor', 'R2', '10k', 'BB1.A27', 270);
  s.jumper('BB1.J21', 'BB1.TN21', RED, 0).jumper('BB1.J25', 'BB1.TN25', RED, 0);
  s.jumper('BB1.A22', 'BB1.BN22', RED, 0).jumper('BB1.A24', 'BB1.BP24', BLACK, 0);
  s.jumper('BB1.B19', 'BB1.B32', GREEN, 0).jumper('BB1.D23', 'BB1.D35', YELLOW, 0).jumper('BB1.C27', 'BB1.C33', BLUE, 0);
  // QA (bottom 36) runs in row C to the station at 59 (LED on row J, cathode into TP59).
  s.seat('bb-resistor', 'R4', '470', 'BB1.E59', 90).seat('bb-led', 'D1', 'Red', 'BB1.J59', 270, { mirror: true, leads: { '2': { x: 30, y: 0 } } });
  s.jumper('BB1.C36', 'BB1.C59', PURPLE, 0);
  // QB … QE run right in rows G / H / I / J to the stations at 39 / 45 / 51 / 57.
  lyingLowB(s, 39, 'R5', '470', 'D2', { short: true }).jumper('BB1.G37', 'BB1.G39', ORANGE, 0);
  lyingLowB(s, 45, 'R6', '470', 'D3', { short: true }).jumper('BB1.H36', 'BB1.H45', BLUE, 0);
  lyingLowB(s, 51, 'R7', '470', 'D4').jumper('BB1.I35', 'BB1.I51', ORANGE, 0);
  lyingLowB(s, 57, 'R8', '470', 'D5').jumper('BB1.J34', 'BB1.J57', BLUE, 0);
  // QF … QH run left in rows G / H / I to the stations at 18 / 9 / 4.
  lyingLowB(s, 18, 'R9', '470', 'D6', { short: true, left: true }).jumper('BB1.G33', 'BB1.G18', BLUE, 0);
  lyingLowB(s, 9, 'R10', '470', 'D7', { short: true }).jumper('BB1.H32', 'BB1.H9', ORANGE, 0);
  lyingLowB(s, 4, 'R11', '470', 'D8').jumper('BB1.I31', 'BB1.I4', BLUE, 0);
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
  tags(s, { 'V(DATA)': [0, -70] });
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
  tags(s, { 'V(DATA)': [0, -70] });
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
