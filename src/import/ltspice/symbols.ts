import type { Orientation } from '../../editor/geometry/orientation';
import type { AscOrientation } from './asc';

/**
 * Verified LTspice → EIM Standard Library symbol mappings.
 *
 * Pin positions are the LTspice symbol-local PIN coordinates of the standard LTspice symbols
 * (lib/sym/*.asy, origin at (0, 0), y down). Every entry was checked two ways:
 *  - against the .asy PIN / PINATTR records of the standard symbol where available;
 *  - against real LTspice-generated schematics: for every placement of the symbol, all its pins
 *    must land on a wire, flag or other pin (thousands of placements, all eight orientations).
 * Pin identity (anode/cathode, + / −, B/C/E, G/D/S, In− / In+ / V+ / V− / OUT) comes from the
 * .asy PinName attributes and graphics; op-amp inputs were additionally confirmed on real
 * schematics (the feedback network always lands on the pin marked In− here).
 *
 * `native` is the EIM anchor id, or null when the EIM symbol has no such pin (op-amp supplies):
 * connections to such pins are reported, never guessed.
 *
 * `base` is the EIM orientation that turns the EIM symbol into the LTspice symbol's R0 pose
 * (e.g. horizontal EIM two-terminal parts are turned so pin 1 points up, like LTspice's).
 */

export interface LtPin {
  /** LTspice PinName (as shown in the summary). */
  name: string;
  x: number;
  y: number;
  /** EIM anchor id, or null if the EIM symbol has no equivalent pin. */
  native: string | null;
}

export interface LtMapping {
  /** symbolKey() of the LTspice symbol. */
  key: string;
  /** EIM built-in symbol id. */
  symbolId: string;
  /** Human-readable LTspice symbol name for the summary. */
  label: string;
  pins: LtPin[];
  base: Orientation;
}

/** EIM two-terminal parts are horizontal with pin 1 on the left: turned so pin 1 is on top. */
const UP: Orientation = { rotation: 270, mirror: false };
const SAME: Orientation = { rotation: 0, mirror: false };
const FLIP: Orientation = { rotation: 180, mirror: false };

const two = (a: [string, number, number, string], b: [string, number, number, string]): LtPin[] => [
  { name: a[0], x: a[1], y: a[2], native: a[3] },
  { name: b[0], x: b[1], y: b[2], native: b[3] },
];

export const LT_MAPPINGS: LtMapping[] = [
  // Passive components. LTspice pins A (top) / B (bottom). EIM pins 1 (left) / 2 (right).
  { key: 'res', symbolId: 'resistor_us', label: 'res', pins: two(['A', 16, 16, '1'], ['B', 16, 96, '2']), base: UP },
  // res2 is LTspice's alternative resistor drawing; EIM always uses its zigzag resistor.
  { key: 'res2', symbolId: 'resistor_us', label: 'res2', pins: two(['A', 16, 0, '1'], ['B', 16, 64, '2']), base: UP },
  { key: 'cap', symbolId: 'capacitor', label: 'cap', pins: two(['A', 16, 0, '1'], ['B', 16, 64, '2']), base: UP },
  // Polarised capacitor: pin A carries the '+' mark and the flat plate (EIM pin 1 = '+').
  { key: 'polcap', symbolId: 'capacitor_pol', label: 'polcap', pins: two(['+', 16, 0, '1'], ['−', 16, 64, '2']), base: UP },
  { key: 'ind', symbolId: 'inductor', label: 'ind', pins: two(['A', 16, 16, '1'], ['B', 16, 96, '2']), base: UP },
  // ind2 = inductor drawn with a phase dot; same pins as ind (the dot is not drawn in EIM).
  { key: 'ind2', symbolId: 'inductor', label: 'ind2', pins: two(['A', 16, 16, '1'], ['B', 16, 96, '2']), base: UP },

  // Sources.
  { key: 'voltage', symbolId: 'vsource_dc', label: 'voltage', pins: two(['+', 0, 16, '+'], ['−', 0, 96, '-']), base: SAME },
  // LTspice's arrow points from + to − (down at R0); EIM's arrow points to its pin 1 (up), so
  // the EIM symbol is turned 180° and its pin 1 is LTspice's −: the arrow keeps its direction.
  { key: 'current', symbolId: 'isource', label: 'current', pins: two(['+', 0, 0, '2'], ['−', 0, 80, '1']), base: FLIP },

  // Diodes: LTspice anode on top (pin '+'), cathode below. EIM: A left, K right.
  { key: 'diode', symbolId: 'diode', label: 'diode', pins: two(['A', 16, 0, 'A'], ['K', 16, 64, 'K']), base: UP },
  { key: 'led', symbolId: 'led', label: 'LED', pins: two(['A', 16, 0, 'A'], ['K', 16, 64, 'K']), base: UP },
  { key: 'zener', symbolId: 'diode_zener', label: 'zener', pins: two(['A', 16, 0, 'A'], ['K', 16, 64, 'K']), base: UP },
  { key: 'schottky', symbolId: 'diode_schottky', label: 'schottky', pins: two(['A', 16, 0, 'A'], ['K', 16, 64, 'K']), base: UP },

  // Transistors: base / gate on the left, collector / drain on top, emitter / source below.
  ...(['npn', 'pnp'] as const).map((k): LtMapping => ({
    key: k,
    symbolId: k,
    label: k,
    pins: [
      { name: 'C', x: 64, y: 0, native: 'C' },
      { name: 'B', x: 0, y: 48, native: 'B' },
      { name: 'E', x: 64, y: 96, native: 'E' },
    ],
    base: SAME,
  })),
  ...(['nmos', 'pmos'] as const).map((k): LtMapping => ({
    key: k,
    symbolId: k,
    label: k,
    pins: [
      { name: 'D', x: 48, y: 0, native: 'D' },
      { name: 'G', x: 0, y: 80, native: 'G' },
      { name: 'S', x: 48, y: 96, native: 'S' },
    ],
    base: SAME,
  })),

  // Op-amps (EIM: '-' input on top, '+' below, OUT on the right; no supply pins).
  {
    key: 'opamps/opamp',
    symbolId: 'opamp',
    label: 'Opamps\\opamp',
    pins: [
      { name: 'In+', x: -32, y: 80, native: '3' },
      { name: 'In−', x: -32, y: 48, native: '2' },
      { name: 'OUT', x: 32, y: 64, native: '1' },
    ],
    base: SAME,
  },
  {
    key: 'opamps/opamp2',
    symbolId: 'opamp',
    label: 'Opamps\\opamp2',
    pins: [
      { name: 'In+', x: -32, y: 80, native: '3' },
      { name: 'In−', x: -32, y: 48, native: '2' },
      { name: 'V+', x: 0, y: 32, native: null },
      { name: 'V−', x: 0, y: 96, native: null },
      { name: 'OUT', x: 32, y: 64, native: '1' },
    ],
    base: SAME,
  },
  {
    key: 'opamps/universalopamp2',
    symbolId: 'opamp',
    label: 'Opamps\\UniversalOpamp2',
    pins: [
      { name: 'In+', x: -32, y: 16, native: '3' },
      { name: 'In−', x: -32, y: -16, native: '2' },
      { name: 'V+', x: 0, y: -32, native: null },
      { name: 'V−', x: 0, y: 32, native: null },
      { name: 'OUT', x: 32, y: 0, native: '1' },
    ],
    base: SAME,
  },
];

export const LT_BY_KEY: Record<string, LtMapping> = Object.fromEntries(LT_MAPPINGS.map((m) => [m.key, m]));

/**
 * LTspice orientation as a transform of symbol-local points (y down), verified on real files:
 * Rn turns the symbol n × 90° clockwise on screen; Mn is Rn followed by a left-right mirror.
 */
export function ltTransform(o: AscOrientation, p: { x: number; y: number }): { x: number; y: number } {
  const turns = { R0: 0, R90: 1, R180: 2, R270: 3, M0: 0, M90: 1, M180: 2, M270: 3 }[o];
  let { x, y } = p;
  for (let i = 0; i < turns; i++) [x, y] = [-y, x];
  if (o[0] === 'M') x = -x;
  return { x: x + 0, y: y + 0 };
}
