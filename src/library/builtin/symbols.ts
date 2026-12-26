import type { PinDef, Point, Rect, SimBinding, SymbolDef, SymbolText } from '../../types';
import { arrow, arrowHead, circle, line, minus, path, plus, poly, rect } from '../../symbols/draw';
import { generateIcSymbol } from '../custom/icGenerator';
import { BREADBOARD_SYMBOLS, DIP_VARIANTS } from '../breadboard/parts';
import { BATTERY_VARIANTS } from '../breadboard/battery';
import { HEADER_DEFAULT_ID, HEADER_VARIANTS } from './pinHeader';
import { IC_LISTED_SYMBOLS, IC_UNLISTED_SYMBOLS } from '../ics/symbols';
import { DIGITAL_LISTED_SYMBOLS } from '../ics/digitalSymbols';
import { seg7Schematic, SEG7_BINDING, SEG7_SCHEMATIC_ID } from './seg7';

/**
 * Standard Library categories, in display order. Built-in and official (repository) symbols
 * share them; a symbol with an unknown category is shown under "Other Components".
 */
export const CATEGORIES = [
  'Passive Components',
  'Semiconductors',
  'Integrated Circuits',
  'Digital ICs',
  'Microcontrollers',
  'Development Boards',
  'Sensors & Modules',
  'Switches & Connectors',
  'Power',
  'Displays',
  'Display Modules',
  'Other Components',
];

/** EIM Library categories (official EIM products, public/library/eim/), in display order. */
export const EIM_CATEGORIES = ['Instruments', 'Development Boards', 'Circuit Modules'];

/** Category used for power symbols (P shortcut). */
export const POWER_CATEGORY = 'Power';

interface Def {
  id: string;
  name: string;
  category: string;
  refPrefix: string;
  defaultValue: string;
  body: string;
  pins: PinDef[];
  bounds: Rect;
  refPos: Point;
  valuePos: Point;
  texts?: SymbolText[];
  keywords?: string[];
  isPower?: boolean;
  hideRef?: boolean;
  hideValue?: boolean;
  colorBody?: string;
}

const def =(d: Def): SymbolDef => ({ ...d, kind: 'builtin' });

/** Standard horizontal two-terminal pins. */
const H2: PinDef[] = [
  { id: '1', x: -30, y: 0 },
  { id: '2', x: 30, y: 0 },
];
/** Standard vertical two-terminal pins (sources). */
const V2: PinDef[] = [
  { id: '1', x: 0, y: -30 },
  { id: '2', x: 0, y: 30 },
];
const leads = (inner: number) => line(-30, 0, -inner, 0) + line(inner, 0, 30, 0);
const vleads = (inner: number) => line(0, -30, 0, -inner) + line(0, inner, 0, 30);

const zigzag = poly([
  [-15, 0], [-12.5, -5], [-7.5, 5], [-2.5, -5], [2.5, 5], [7.5, -5], [12.5, 5], [15, 0],
]);
const iecBody = rect(-15, -6, 30, 12);
const capPlates = line(-3, -10, -3, 10) + line(3, -10, 3, 10);
const diodeTri = poly([[-7, -8], [-7, 8], [7, 0]], true);
const diodeLeads = leads(7);
const bjtBase = line(-30, 0, -7, 0) + line(-7, -9, -7, 9) + circle(2, 0, 15);
const bjtPins: PinDef[] = [
  { id: 'B', x: -30, y: 0, name: 'B' },
  { id: 'C', x: 10, y: -30, name: 'C' },
  { id: 'E', x: 10, y: 30, name: 'E' },
];
const fetPins: PinDef[] = [
  { id: 'G', x: -30, y: 0, name: 'G' },
  { id: 'D', x: 10, y: -30, name: 'D' },
  { id: 'S', x: 10, y: 30, name: 'S' },
];
const fetCommon =
  line(-30, 0, -8, 0) +
  line(-8, -10, -8, 10) +
  line(-4, -12, -4, -6) +
  line(-4, -3, -4, 3) +
  line(-4, 6, -4, 12) +
  poly([[-4, -9], [10, -9], [10, -30]]) +
  poly([[-4, 9], [10, 9], [10, 30]]) +
  line(10, 0, 10, 9) +
  circle(3, 0, 16);
// LED: the monochrome body, plus a coloured variant (filled triangle, coloured light arrows).
// The triangle keeps its currentColor outline; light colours get a dark edge under the arrows.
const ledArrows = arrow(-1, -11, 7, -19) + arrow(5, -11, 13, -19);
const ledBody = diodeLeads + diodeTri + line(7, -8, 7, 8) + ledArrows;
const ledColorBody =
  diodeLeads +
  diodeTri.replace('/>', ' fill="{{accent}}"/>') +
  line(7, -8, 7, 8) +
  `<g stroke="{{edge}}" stroke-width="3">${ledArrows.replace(/currentColor/g, '{{edge}}')}</g>` +
  `<g stroke="{{accent}}">${ledArrows.replace(/currentColor/g, '{{accent}}')}</g>`;

const opampTri = poly([[-20, -25], [-20, 25], [25, 0]], true);
const opampPins: PinDef[] = [
  { id: '2', x: -40, y: -10, name: '-' },
  { id: '3', x: -40, y: 10, name: '+' },
  { id: '1', x: 40, y: 0, name: 'OUT' },
];
const opampLeads = line(-40, -10, -20, -10) + line(-40, 10, -20, 10) + line(25, 0, 40, 0);
const opampSigns = minus(-14, -10) + plus(-14, 10);

const ne555 = generateIcSymbol({
  id: 'ne555',
  name: 'NE555 Timer',
  refPrefix: 'U',
  defaultValue: 'NE555',
  pins: [
    { number: '2', name: 'TRIG', side: 'left' },
    { number: '6', name: 'THR', side: 'left' },
    { number: '5', name: 'CV', side: 'left' },
    { number: '3', name: 'OUT', side: 'right' },
    { number: '7', name: 'DIS', side: 'right' },
    { number: '8', name: 'VCC', side: 'top' },
    { number: '4', name: 'RST', side: 'top' },
    { number: '1', name: 'GND', side: 'bottom' },
  ],
});

const genericIc = generateIcSymbol({
  id: 'ic_generic',
  name: 'Generic IC',
  refPrefix: 'U',
  defaultValue: 'IC',
  pins: [
    { number: '1', name: '', side: 'left' },
    { number: '2', name: '', side: 'left' },
    { number: '3', name: '', side: 'left' },
    { number: '4', name: '', side: 'left' },
    { number: '8', name: '', side: 'right' },
    { number: '7', name: '', side: 'right' },
    { number: '6', name: '', side: 'right' },
    { number: '5', name: '', side: 'right' },
  ],
});

const BEFORE_CONNECTORS: SymbolDef[] = [
  // ───────────── Passive ─────────────
  def({
    id: 'resistor_us', name: 'Resistor (US)', category: 'Passive Components', refPrefix: 'R', defaultValue: '10k',
    body: leads(15) + zigzag, pins: H2, bounds: { x: -30, y: -6, w: 60, h: 12 },
    refPos: { x: 0, y: -13 }, valuePos: { x: 0, y: 13 }, keywords: ['resistor', 'zigzag', 'ohm'],
  }),
  def({
    id: 'resistor_iec', name: 'Resistor (IEC)', category: 'Passive Components', refPrefix: 'R', defaultValue: '10k',
    body: leads(15) + iecBody, pins: H2, bounds: { x: -30, y: -6, w: 60, h: 12 },
    refPos: { x: 0, y: -14 }, valuePos: { x: 0, y: 14 }, keywords: ['resistor', 'rectangle', 'ohm'],
  }),
  def({
    id: 'capacitor', name: 'Capacitor', category: 'Passive Components', refPrefix: 'C', defaultValue: '100n',
    body: leads(3) + capPlates, pins: H2, bounds: { x: -30, y: -10, w: 60, h: 20 },
    refPos: { x: 0, y: -17 }, valuePos: { x: 0, y: 17 }, keywords: ['capacitor', 'cap', 'ceramic'],
  }),
  def({
    id: 'capacitor_pol', name: 'Polarized Capacitor', category: 'Passive Components', refPrefix: 'C', defaultValue: '10u',
    body: line(-30, 0, -3, 0) + line(4, 0, 30, 0) + line(-3, -10, -3, 10) + path('M 6 -10 Q 2 0 6 10') + plus(-10, -8, 2.5),
    pins: H2, bounds: { x: -30, y: -11, w: 60, h: 22 },
    refPos: { x: 0, y: -17 }, valuePos: { x: 0, y: 17 }, keywords: ['capacitor', 'electrolytic', 'polarized'],
  }),
  def({
    id: 'capacitor_var', name: 'Variable Capacitor', category: 'Passive Components', refPrefix: 'C', defaultValue: '10-100p',
    body: leads(3) + capPlates + arrow(-10, 10, 10, -12), pins: H2, bounds: { x: -30, y: -12, w: 60, h: 24 },
    refPos: { x: 0, y: -19 }, valuePos: { x: 0, y: 18 }, keywords: ['capacitor', 'trimmer', 'variable'],
  }),
  def({
    id: 'inductor', name: 'Inductor', category: 'Passive Components', refPrefix: 'L', defaultValue: '10u',
    body: line(-30, 0, -20, 0) + line(20, 0, 30, 0) + path('M -20 0 a 5 5 0 0 1 10 0 a 5 5 0 0 1 10 0 a 5 5 0 0 1 10 0 a 5 5 0 0 1 10 0'),
    pins: H2, bounds: { x: -30, y: -6, w: 60, h: 7 },
    refPos: { x: 0, y: -13 }, valuePos: { x: 0, y: 9 }, keywords: ['inductor', 'coil', 'choke'],
  }),
  def({
    id: 'potentiometer', name: 'Potentiometer', category: 'Passive Components', refPrefix: 'RV', defaultValue: '10k',
    body: leads(15) + iecBody + line(0, -30, 0, -14) + arrowHead(0, -20, 0, -7, 7, 3),
    pins: [...H2, { id: '3', x: 0, y: -30, name: 'W' }], bounds: { x: -30, y: -30, w: 60, h: 36 },
    refPos: { x: -18, y: -16 }, valuePos: { x: 0, y: 14 }, keywords: ['potentiometer', 'pot', 'variable resistor', 'trimmer'],
  }),
  def({
    id: 'thermistor', name: 'Thermistor', category: 'Passive Components', refPrefix: 'TH', defaultValue: 'NTC 10k',
    body: leads(15) + iecBody + poly([[-14, 11], [10, -11], [16, -11]]),
    pins: H2, bounds: { x: -30, y: -11, w: 60, h: 22 },
    refPos: { x: 0, y: -18 }, valuePos: { x: 0, y: 17 }, keywords: ['thermistor', 'ntc', 'ptc', 'temperature'],
  }),
  def({
    id: 'photoresistor', name: 'Photoresistor', category: 'Passive Components', refPrefix: 'R', defaultValue: 'LDR',
    body: leads(15) + iecBody + arrow(-14, -24, -6, -9) + arrow(-4, -24, 4, -9),
    pins: H2, bounds: { x: -30, y: -24, w: 60, h: 30 },
    refPos: { x: 18, y: -16 }, valuePos: { x: 0, y: 14 }, keywords: ['ldr', 'photoresistor', 'light', 'photocell'],
  }),

  // ───────────── Semiconductor ─────────────
  def({
    id: 'diode', name: 'Diode', category: 'Semiconductors', refPrefix: 'D', defaultValue: '1N4148',
    body: diodeLeads + diodeTri + line(7, -8, 7, 8),
    pins: [{ id: 'A', x: -30, y: 0, name: 'A' }, { id: 'K', x: 30, y: 0, name: 'K' }],
    bounds: { x: -30, y: -8, w: 60, h: 16 }, refPos: { x: 0, y: -15 }, valuePos: { x: 0, y: 15 },
    keywords: ['diode', 'rectifier'],
  }),
  def({
    id: 'diode_zener', name: 'Zener Diode', category: 'Semiconductors', refPrefix: 'D', defaultValue: '5V1',
    body: diodeLeads + diodeTri + poly([[4, -10], [7, -8], [7, 8], [10, 10]]),
    pins: [{ id: 'A', x: -30, y: 0, name: 'A' }, { id: 'K', x: 30, y: 0, name: 'K' }],
    bounds: { x: -30, y: -10, w: 60, h: 20 }, refPos: { x: 0, y: -16 }, valuePos: { x: 0, y: 16 },
    keywords: ['zener', 'diode', 'regulator'],
  }),
  def({
    id: 'diode_schottky', name: 'Schottky Diode', category: 'Semiconductors', refPrefix: 'D', defaultValue: '1N5819',
    body: diodeLeads + diodeTri + poly([[11, -5], [11, -8], [7, -8], [7, 8], [3, 8], [3, 5]]),
    pins: [{ id: 'A', x: -30, y: 0, name: 'A' }, { id: 'K', x: 30, y: 0, name: 'K' }],
    bounds: { x: -30, y: -8, w: 60, h: 16 }, refPos: { x: 0, y: -15 }, valuePos: { x: 0, y: 15 },
    keywords: ['schottky', 'diode'],
  }),
  def({
    id: 'led', name: 'LED', category: 'Semiconductors', refPrefix: 'D', defaultValue: 'Red',
    body: ledBody, colorBody: ledColorBody,
    pins: [{ id: 'A', x: -30, y: 0, name: 'A' }, { id: 'K', x: 30, y: 0, name: 'K' }],
    bounds: { x: -30, y: -19, w: 60, h: 27 }, refPos: { x: -14, y: -15 }, valuePos: { x: 0, y: 15 },
    keywords: ['led', 'light emitting diode', 'lamp'],
  }),
  def({
    id: 'photodiode', name: 'Photodiode', category: 'Semiconductors', refPrefix: 'D', defaultValue: 'BPW34',
    body: diodeLeads + diodeTri + line(7, -8, 7, 8) + arrow(7, -21, -1, -11) + arrow(13, -21, 5, -11),
    pins: [{ id: 'A', x: -30, y: 0, name: 'A' }, { id: 'K', x: 30, y: 0, name: 'K' }],
    bounds: { x: -30, y: -21, w: 60, h: 29 }, refPos: { x: -14, y: -15 }, valuePos: { x: 0, y: 15 },
    keywords: ['photodiode', 'light', 'sensor', 'diode'],
  }),
  def({
    id: 'npn', name: 'NPN Transistor', category: 'Semiconductors', refPrefix: 'Q', defaultValue: '2N3904',
    body: bjtBase + poly([[-7, -4], [10, -13], [10, -30]]) + poly([[-7, 4], [10, 13], [10, 30]]) + arrowHead(-7, 4, 7.5, 11.7, 6, 2.6),
    pins: bjtPins, bounds: { x: -30, y: -30, w: 47, h: 60 },
    refPos: { x: 22, y: -6 }, valuePos: { x: 22, y: 6 }, keywords: ['npn', 'bjt', 'transistor'],
  }),
  def({
    id: 'pnp', name: 'PNP Transistor', category: 'Semiconductors', refPrefix: 'Q', defaultValue: '2N3906',
    body: bjtBase + poly([[-7, -4], [10, -13], [10, -30]]) + poly([[-7, 4], [10, 13], [10, 30]]) + arrowHead(7, 11.4, -5, 5.1, 6, 2.6),
    pins: bjtPins, bounds: { x: -30, y: -30, w: 47, h: 60 },
    refPos: { x: 22, y: -6 }, valuePos: { x: 22, y: 6 }, keywords: ['pnp', 'bjt', 'transistor'],
  }),
  def({
    id: 'nmos', name: 'N-MOSFET', category: 'Semiconductors', refPrefix: 'Q', defaultValue: '2N7000',
    body: fetCommon + line(10, 0, 4, 0) + arrowHead(10, 0, -3, 0, 6, 2.6),
    pins: fetPins, bounds: { x: -30, y: -30, w: 49, h: 60 },
    refPos: { x: 24, y: -6 }, valuePos: { x: 24, y: 6 }, keywords: ['nmos', 'mosfet', 'fet', 'transistor', 'n-channel'],
  }),
  def({
    id: 'pmos', name: 'P-MOSFET', category: 'Semiconductors', refPrefix: 'Q', defaultValue: 'BS250',
    body: fetCommon + line(-3, 0, 4, 0) + arrowHead(-3, 0, 10, 0, 6, 2.6),
    pins: fetPins, bounds: { x: -30, y: -30, w: 49, h: 60 },
    refPos: { x: 24, y: -6 }, valuePos: { x: 24, y: 6 }, keywords: ['pmos', 'mosfet', 'fet', 'transistor', 'p-channel'],
  }),

  // ───────────── IC & Analog ─────────────
  def({
    id: 'opamp', name: 'Op-Amp', category: 'Integrated Circuits', refPrefix: 'U', defaultValue: 'LM358',
    body: opampLeads + opampTri + opampSigns, pins: opampPins, bounds: { x: -40, y: -25, w: 80, h: 50 },
    refPos: { x: 12, y: -22 }, valuePos: { x: 12, y: 22 }, keywords: ['opamp', 'operational amplifier', 'amplifier'],
  }),
  def({
    id: 'opamp_supply', name: 'Op-Amp (with supply pins)', category: 'Integrated Circuits', refPrefix: 'U', defaultValue: 'LM358',
    body: opampLeads + opampTri + opampSigns + line(0, -30, 0, -14) + line(0, 14, 0, 30),
    pins: [...opampPins, { id: '8', x: 0, y: -30, name: 'V+' }, { id: '4', x: 0, y: 30, name: 'V-' }],
    bounds: { x: -40, y: -30, w: 80, h: 60 },
    refPos: { x: 16, y: -22 }, valuePos: { x: 16, y: 22 }, keywords: ['opamp', 'operational amplifier', 'amplifier', 'supply', 'lm358', 'tl072', 'lm741', 'mcp6002'],
  }),
  def({
    id: 'comparator', name: 'Comparator', category: 'Integrated Circuits', refPrefix: 'U', defaultValue: 'LM393',
    body: opampLeads + opampTri + opampSigns + poly([[-4, 5], [4, 5], [4, -5]]) + poly([[0, 5], [0, -5], [8, -5]]),
    pins: opampPins, bounds: { x: -40, y: -25, w: 80, h: 50 },
    refPos: { x: 12, y: -22 }, valuePos: { x: 12, y: 22 }, keywords: ['comparator', 'schmitt'],
  }),
  // Dedicated ICs (src/library/ics): per device its schematic symbol (dual op-amps: amplifier A;
  // amplifier B is chosen in Properties) and its functional block. Packages: Breadboard Library.
  ...IC_LISTED_SYMBOLS,
  { ...ne555, category: 'Integrated Circuits', kind: 'builtin', keywords: ['555', 'timer', 'ne555', 'oscillator', 'block', 'functional block'] },
  { ...genericIc, category: 'Integrated Circuits', kind: 'builtin', keywords: ['ic', 'chip', 'generic', 'dip'] },
  // V2.2.0: digital CMOS ICs (src/library/ics/digital.ts): per device its schematic symbol and its
  // functional block; the DIP-14 / DIP-16 packages are in the Breadboard Library.
  ...DIGITAL_LISTED_SYMBOLS,

  // ───────────── Switches & Connectors ─────────────
  def({
    id: 'pushbutton', name: 'Push Button', category: 'Switches & Connectors', refPrefix: 'SW', defaultValue: '',
    body: line(-30, 0, -14, 0) + line(14, 0, 30, 0) + circle(-12, 0, 2) + circle(12, 0, 2) +
      line(-14, -7, 14, -7) + line(0, -7, 0, -15) + line(-6, -15, 6, -15),
    pins: H2, bounds: { x: -30, y: -15, w: 60, h: 17 }, refPos: { x: 0, y: 10 }, valuePos: { x: 0, y: 20 },
    keywords: ['push button', 'button', 'switch', 'momentary', 'tactile'],
  }),
  def({
    id: 'switch_spst', name: 'SPST Switch', category: 'Switches & Connectors', refPrefix: 'SW', defaultValue: '',
    body: line(-30, 0, -14, 0) + line(14, 0, 30, 0) + circle(-12, 0, 2) + circle(12, 0, 2) + line(-10.5, -1.5, 11, -11),
    pins: H2, bounds: { x: -30, y: -11, w: 60, h: 13 }, refPos: { x: 0, y: -18 }, valuePos: { x: 0, y: 10 },
    keywords: ['spst', 'switch', 'toggle'],
  }),
  def({
    id: 'switch_spdt', name: 'SPDT Switch', category: 'Switches & Connectors', refPrefix: 'SW', defaultValue: '',
    body: line(-30, 0, -14, 0) + line(14, -10, 30, -10) + line(14, 10, 30, 10) +
      circle(-12, 0, 2) + circle(12, -10, 2) + circle(12, 10, 2) + line(-10.5, -1, 10, -8),
    pins: [{ id: '1', x: -30, y: 0 }, { id: '2', x: 30, y: -10 }, { id: '3', x: 30, y: 10 }],
    bounds: { x: -30, y: -12, w: 60, h: 24 }, refPos: { x: 0, y: -19 }, valuePos: { x: 0, y: 19 },
    keywords: ['spdt', 'switch', 'changeover', 'toggle'],
  }),
  HEADER_VARIANTS.find((s) => s.id === HEADER_DEFAULT_ID)!,
];

/**
 * v0.9.9: Connector (2-pin) and Pin Header (1x4) are replaced in the library by the configurable
 * Pin Header / Connector; they stay resolvable for saved projects (never listed).
 */
export const LEGACY_SYMBOLS: SymbolDef[] = ([
  def({
    id: 'conn_2', name: 'Connector (2-pin)', category: 'Switches & Connectors', refPrefix: 'J', defaultValue: 'Conn_01x02',
    body: rect(-10, -18, 14, 36) + line(-30, -10, -10, -10) + line(-30, 10, -10, 10) + circle(-3, -10, 2.5) + circle(-3, 10, 2.5),
    pins: [{ id: '1', x: -30, y: -10 }, { id: '2', x: -30, y: 10 }],
    bounds: { x: -30, y: -18, w: 34, h: 36 }, refPos: { x: -3, y: -25 }, valuePos: { x: -3, y: 25 },
    keywords: ['connector', 'terminal', 'header', 'screw'],
  }),
  def({
    id: 'pin_header', name: 'Pin Header (1x4)', category: 'Switches & Connectors', refPrefix: 'J', defaultValue: 'Conn_01x04',
    body: rect(-10, -38, 14, 76) +
      [-30, -10, 10, 30].map((y) => line(-30, y, -10, y) + rect(-5, y - 2.5, 5, 5)).join(''),
    pins: [-30, -10, 10, 30].map((y, i) => ({ id: String(i + 1), x: -30, y })),
    bounds: { x: -30, y: -38, w: 34, h: 76 }, refPos: { x: -3, y: -45 }, valuePos: { x: -3, y: 45 },
    keywords: ['header', 'pin header', 'connector', 'jumper'],
  }),
] as SymbolDef[]).map((s) => ({ ...s, sim: { model: 'connector', pins: {} } }));

const AFTER_CONNECTORS: SymbolDef[] = [

  // ───────────── Power & Sources ─────────────
  def({
    id: 'vcc', name: 'VCC', category: 'Power', refPrefix: '#PWR', defaultValue: 'VCC',
    body: line(0, 0, 0, -10) + line(-8, -10, 8, -10),
    pins: [{ id: '1', x: 0, y: 0 }], bounds: { x: -8, y: -10, w: 16, h: 10 },
    refPos: { x: 0, y: 12 }, valuePos: { x: 0, y: -17 }, isPower: true, hideRef: true,
    keywords: ['vcc', 'power', 'supply', 'vdd', '+5v', '+3v3', 'rail'],
  }),
  def({
    id: 'gnd', name: 'GND', category: 'Power', refPrefix: '#PWR', defaultValue: 'GND',
    body: line(0, 0, 0, 10) + line(-10, 10, 10, 10) + line(-6, 14, 6, 14) + line(-2, 18, 2, 18),
    pins: [{ id: '1', x: 0, y: 0 }], bounds: { x: -10, y: 0, w: 20, h: 18 },
    refPos: { x: 0, y: -8 }, valuePos: { x: 0, y: 26 }, isPower: true, hideRef: true, hideValue: true,
    keywords: ['gnd', 'ground', 'earth', '0v', 'power'],
  }),
  def({
    id: 'battery', name: 'Battery', category: 'Power', refPrefix: 'BT', defaultValue: '9V',
    body: line(-30, 0, -9, 0) + line(9, 0, 30, 0) + line(-9, -10, -9, 10) + line(-4, -5, -4, 5) +
      line(4, -10, 4, 10) + line(9, -5, 9, 5) + line(-1, 0, 1, 0) + plus(-15, -8, 2.5),
    pins: [{ id: '+', x: -30, y: 0, name: '+' }, { id: '-', x: 30, y: 0, name: '-' }],
    bounds: { x: -30, y: -11, w: 60, h: 21 }, refPos: { x: 0, y: -17 }, valuePos: { x: 0, y: 17 },
    keywords: ['battery', 'cell', 'power'],
  }),
  def({
    id: 'vsource_dc', name: 'DC Voltage Source', category: 'Power', refPrefix: 'V', defaultValue: '5V',
    body: vleads(12) + circle(0, 0, 12) + plus(0, -5, 3) + minus(0, 6, 3),
    pins: [{ id: '+', x: 0, y: -30, name: '+' }, { id: '-', x: 0, y: 30, name: '-' }],
    bounds: { x: -12, y: -30, w: 24, h: 60 }, refPos: { x: 18, y: -6 }, valuePos: { x: 18, y: 6 },
    keywords: ['voltage source', 'dc', 'supply', 'source'],
  }),
  def({
    id: 'isource', name: 'Current Source', category: 'Power', refPrefix: 'I', defaultValue: '1mA',
    body: vleads(12) + circle(0, 0, 12) + arrow(0, 7, 0, -8, 6, 2.6),
    pins: V2, bounds: { x: -12, y: -30, w: 24, h: 60 }, refPos: { x: 18, y: -6 }, valuePos: { x: 18, y: 6 },
    keywords: ['current source', 'source'],
  }),
  // V2: ideal waveform voltage sources (parameters in config.wave; value = a summary).
  ...([
    ['vsource_sine', 'Sine Voltage Source', 'SINE 1 V 1 kHz', 'M -8 0 C -6 -8 -2 -8 0 0 S 6 8 8 0', ['sine', 'ac', 'sinusoidal', 'signal']],
    ['vsource_square', 'Square Wave Source', 'SQUARE 1 V 1 kHz', 'M -8 4 L -5 4 L -5 -4 L 1 -4 L 1 4 L 6 4 L 6 -4 L 8 -4', ['square', 'clock', 'signal']],
    ['vsource_triangle', 'Triangle Wave Source', 'TRIANGLE 1 V 1 kHz', 'M -8 2 L -5 -4 L 1 4 L 7 -4 L 8 -2', ['triangle', 'ramp', 'signal']],
    ['vsource_pulse', 'Pulse Voltage Source', 'PULSE 0–5 V 1 kHz 50 %', 'M -8 4 L -4 4 L -3 -4 L 3 -4 L 4 4 L 8 4', ['pulse', 'step', 'signal']],
  ] as const).map(([id, name, value, glyph, kw]) =>
    def({
      id, name, category: 'Power', refPrefix: 'V', defaultValue: value,
      body: vleads(12) + circle(0, 0, 12) + path(glyph) + plus(6, -19, 2.5),
      pins: [{ id: '+', x: 0, y: -30, name: '+' }, { id: '-', x: 0, y: 30, name: '-' }],
      bounds: { x: -12, y: -30, w: 24, h: 60 }, refPos: { x: 18, y: -6 }, valuePos: { x: 18, y: 6 },
      keywords: ['voltage source', 'waveform', 'source', ...kw],
    }),
  ),
  def({
    id: 'buzzer', name: 'Buzzer', category: 'Other Components', refPrefix: 'BZ', defaultValue: 'Buzzer',
    body: path('M -14 4 L 14 4 A 14 14 0 0 0 -14 4 Z') + line(-10, 4, -10, 20) + line(10, 4, 10, 20) + plus(-17, 12, 2.5),
    pins: [{ id: '+', x: -10, y: 20, name: '+' }, { id: '-', x: 10, y: 20, name: '-' }],
    bounds: { x: -20, y: -10, w: 34, h: 30 }, refPos: { x: 22, y: -4 }, valuePos: { x: 22, y: 8 },
    keywords: ['buzzer', 'piezo', 'beeper', 'sounder'],
  }),
  def({
    id: 'speaker', name: 'Speaker', category: 'Other Components', refPrefix: 'LS', defaultValue: '8Ω',
    body: rect(-10, -12, 6, 24) + poly([[-4, -12], [8, -22], [8, 22], [-4, 12]], true) +
      line(-30, -10, -10, -10) + line(-30, 10, -10, 10),
    pins: [{ id: '1', x: -30, y: -10 }, { id: '2', x: -30, y: 10 }],
    bounds: { x: -30, y: -22, w: 38, h: 44 }, refPos: { x: 0, y: -29 }, valuePos: { x: 0, y: 29 },
    keywords: ['speaker', 'loudspeaker', 'audio'],
  }),
  def({
    id: 'motor', name: 'Motor', category: 'Other Components', refPrefix: 'M', defaultValue: 'DC Motor',
    body: vleads(14) + circle(0, 0, 14),
    texts: [{ x: 0, y: 0.5, text: 'M', size: 13, anchor: 'middle' }],
    pins: V2, bounds: { x: -14, y: -30, w: 28, h: 60 }, refPos: { x: 20, y: -6 }, valuePos: { x: 20, y: 6 },
    keywords: ['motor', 'dc motor'],
  }),
  // V2.2.0: seven-segment display (common cathode); the physical display is in the Breadboard Library.
  seg7Schematic(),
];

/**
 * V2 electrical models of built-in symbols (data, read only by src/sim): model id and
 * model terminal → pin id. Symbols not listed are not simulated (reported, never guessed).
 * Current source: its arrow points to pin 1, so current flows from pin 2 through it to pin 1.
 */
/**
 * V2: artwork of interactive parts in their other state, drawn only while a simulation runs
 * (`sim/ui/simArtwork.ts`). The definitions above show the default state (open, throw to pin 2,
 * released); Design Mode and exports always draw those.
 */
export const SIM_STATE_BODIES = {
  /** SPST closed: the lever lies on both contacts. */
  spstClosed: line(-30, 0, -14, 0) + line(14, 0, 30, 0) + circle(-12, 0, 2) + circle(12, 0, 2) + line(-10.5, -1.6, 10.5, -1.6),
  /** SPDT common → pin 3: the lever turns down to the lower contact. */
  spdtThrow3: line(-30, 0, -14, 0) + line(14, -10, 30, -10) + line(14, 10, 30, 10) +
    circle(-12, 0, 2) + circle(12, -10, 2) + circle(12, 10, 2) + line(-10.5, 1, 10, 8),
  /** Push button pressed: the bar rests on the contacts. */
  buttonPressed: line(-30, 0, -14, 0) + line(14, 0, 30, 0) + circle(-12, 0, 2) + circle(12, 0, 2) +
    line(-14, -2.6, 14, -2.6) + line(0, -2.6, 0, -10.6) + line(-6, -10.6, 6, -10.6),
};

const SIM_BINDINGS: Record<string, SimBinding> = {
  resistor_us: { model: 'resistor', pins: { p: '1', n: '2' } },
  resistor_iec: { model: 'resistor', pins: { p: '1', n: '2' } },
  potentiometer: { model: 'potentiometer', pins: { a: '1', b: '2', w: '3' } },
  capacitor: { model: 'capacitor', pins: { p: '1', n: '2' } },
  capacitor_pol: { model: 'capacitor', pins: { p: '1', n: '2' } },
  inductor: { model: 'inductor', pins: { p: '1', n: '2' } },
  diode: { model: 'diode', pins: { a: 'A', k: 'K' } },
  diode_schottky: { model: 'diode', pins: { a: 'A', k: 'K' } },
  diode_zener: { model: 'zener', pins: { a: 'A', k: 'K' } },
  led: { model: 'led', pins: { a: 'A', k: 'K' } },
  switch_spst: { model: 'switch', pins: { p: '1', n: '2' } },
  pushbutton: { model: 'pushbutton', pins: { p: '1', n: '2' } },
  switch_spdt: { model: 'spdt', pins: { c: '1', t2: '2', t3: '3' } },
  battery: { model: 'vdc', pins: { p: '+', n: '-' } },
  vsource_dc: { model: 'vdc', pins: { p: '+', n: '-' } },
  isource: { model: 'idc', pins: { from: '2', to: '1' } },
  vsource_sine: { model: 'vsine', pins: { p: '+', n: '-' } },
  vsource_square: { model: 'vsquare', pins: { p: '+', n: '-' } },
  vsource_triangle: { model: 'vtriangle', pins: { p: '+', n: '-' } },
  vsource_pulse: { model: 'vpulse', pins: { p: '+', n: '-' } },
  npn: { model: 'npn', pins: { c: 'C', b: 'B', e: 'E' } },
  pnp: { model: 'pnp', pins: { c: 'C', b: 'B', e: 'E' } },
  nmos: { model: 'nmos', pins: { d: 'D', g: 'G', s: 'S' } },
  pmos: { model: 'pmos', pins: { d: 'D', g: 'G', s: 'S' } },
  opamp_supply: { model: 'opamp', pins: { inp: '3', inn: '2', out: '1', vp: '8', vn: '4' } },
  ne555: { model: 'timer', pins: { vcc: '8', gnd: '1', trig: '2', thr: '6', cv: '5', rst: '4', out: '3', dis: '7' } },
  [SEG7_SCHEMATIC_ID]: SEG7_BINDING,
};

export const BUILTIN_SYMBOLS: SymbolDef[] = [...BEFORE_CONNECTORS, ...AFTER_CONNECTORS].map((s) => (SIM_BINDINGS[s.id] ? { ...s, sim: SIM_BINDINGS[s.id] } : s));

/** Built-in lookup: Standard Library built-ins plus the Breadboard Library (listed separately). */
export const BUILTIN_BY_ID: Record<string, SymbolDef> = Object.fromEntries(
  [...BUILTIN_SYMBOLS, ...IC_UNLISTED_SYMBOLS, ...LEGACY_SYMBOLS, ...HEADER_VARIANTS.filter((s) => s.id !== HEADER_DEFAULT_ID), ...BREADBOARD_SYMBOLS, ...DIP_VARIANTS, ...BATTERY_VARIANTS].map((s) => [s.id, s]),
);
