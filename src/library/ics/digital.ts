// Digital CMOS ICs (V2.2.0): ONE device definition per IC, shared by its three representations
// (A. schematic symbol, B. educational functional block, C. DIP-14 / DIP-16 package), exactly as
// the analog ICs in devices.ts. Pin ids are the physical pin numbers. Pinouts, supply ranges and
// functions come only from the manufacturer's datasheet named in `source` (TI); the electrical
// model is src/sim/engine/logic.ts with parameters in src/sim/models/catalog.ts. Pure data.

import type { IcDevice } from './devices';

/** Category of the digital ICs in the Standard Library. */
export const DIGITAL_CATEGORY = 'Digital ICs';

export const DIGITAL_DEVICES: IcDevice[] = [
  {
    key: 'cd4017',
    part: 'CD4017B',
    title: 'CD4017B Decade Counter',
    family: 'logic',
    dip: 16,
    // TI CD4017B (SCHS027C), terminal assignment, top view.
    pins: {
      '1': 'Q5', '2': 'Q1', '3': 'Q0', '4': 'Q2', '5': 'Q6', '6': 'Q7', '7': 'Q3', '8': 'VSS',
      '9': 'Q8', '10': 'Q4', '11': 'Q9', '12': 'CARRY OUT', '13': 'CLOCK INHIBIT', '14': 'CLOCK', '15': 'RESET', '16': 'VDD',
    },
    blockNames: {
      '1': 'Q5', '2': 'Q1', '3': 'Q0', '4': 'Q2', '5': 'Q6', '6': 'Q7', '7': 'Q3', '8': 'VSS',
      '9': 'Q8', '10': 'Q4', '11': 'Q9', '12': 'CO', '13': 'INH', '14': 'CLK', '15': 'RST', '16': 'VDD',
    },
    binding: {
      model: 'logic',
      pins: { vdd: '16', vss: '8', clk: '14', inh: '13', rst: '15', q0: '3', q1: '2', q2: '4', q3: '7', q4: '10', q5: '1', q6: '5', q7: '6', q8: '9', q9: '11', co: '12' },
    },
    vp: '16',
    vn: '8',
    source: 'TI CD4017B datasheet SCHS027C (terminal assignment, timing diagram, static characteristics)',
    summary: 'Johnson decade counter with ten decoded outputs: one of Q0–Q9 is high; it advances on each rising CLOCK edge while CLOCK INHIBIT is low; RESET high returns it to Q0; CARRY OUT is high for counts 0–4. Supply 3–18 V.',
    keywords: ['4017', 'cd4017', 'decade counter', 'johnson counter', 'counter', 'divide by 10', 'led chaser', 'sequencer', 'cmos', '4000 series', 'logic'],
  },
  {
    key: 'cd4026',
    part: 'CD4026B',
    title: 'CD4026B Decade Counter / 7-Segment Driver',
    family: 'logic',
    dip: 16,
    // TI CD4026B, terminal assignment, top view.
    pins: {
      '1': 'CLOCK', '2': 'CLOCK INHIBIT', '3': 'DISPLAY ENABLE IN', '4': 'DISPLAY ENABLE OUT', '5': 'CARRY OUT', '6': 'f', '7': 'g', '8': 'VSS',
      '9': 'd', '10': 'a', '11': 'e', '12': 'b', '13': 'c', '14': 'UNGATED C SEGMENT', '15': 'RESET', '16': 'VDD',
    },
    blockNames: {
      '1': 'CLK', '2': 'INH', '3': 'DEI', '4': 'DEO', '5': 'CO', '6': 'f', '7': 'g', '8': 'VSS',
      '9': 'd', '10': 'a', '11': 'e', '12': 'b', '13': 'c', '14': 'c′', '15': 'RST', '16': 'VDD',
    },
    binding: {
      model: 'logic',
      pins: { vdd: '16', vss: '8', clk: '1', inh: '2', rst: '15', dei: '3', a: '10', b: '12', c: '13', d: '9', e: '11', f: '6', g: '7', deo: '4', co: '5', cu: '14' },
    },
    vp: '16',
    vn: '8',
    source: 'TI CD4026B datasheet (terminal assignment, segment display figure, static characteristics)',
    summary: 'Decade counter with a seven-segment decoder: segments a–g drive a common-cathode display (through resistors); DISPLAY ENABLE IN low blanks the segments; RESET high clears to 0; CARRY OUT is high for counts 0–4. Supply 3–18 V.',
    keywords: ['4026', 'cd4026', 'decade counter', 'seven segment', '7-segment', 'display driver', 'counter', 'decoder', 'cmos', '4000 series', 'logic'],
  },
  {
    key: 'cd4013',
    part: 'CD4013B',
    title: 'CD4013B Dual D Flip-Flop',
    family: 'logic',
    dip: 14,
    // TI CD4013B (SCHS023E), terminal assignment, top view.
    pins: {
      '1': 'Q1', '2': 'Q̄1', '3': 'CLOCK 1', '4': 'RESET 1', '5': 'DATA 1', '6': 'SET 1', '7': 'VSS',
      '8': 'SET 2', '9': 'DATA 2', '10': 'RESET 2', '11': 'CLOCK 2', '12': 'Q̄2', '13': 'Q2', '14': 'VDD',
    },
    blockNames: {
      '1': 'Q1', '2': 'Q̄1', '3': 'CLK1', '4': 'R1', '5': 'D1', '6': 'S1', '7': 'VSS',
      '8': 'S2', '9': 'D2', '10': 'R2', '11': 'CLK2', '12': 'Q̄2', '13': 'Q2', '14': 'VDD',
    },
    binding: {
      model: 'logic',
      pins: { vdd: '14', vss: '7', clk1: '3', d1: '5', r1: '4', s1: '6', clk2: '11', d2: '9', r2: '10', s2: '8', q1: '1', nq1: '2', q2: '13', nq2: '12' },
    },
    vp: '14',
    vn: '7',
    source: 'TI CD4013B datasheet SCHS023E (terminal assignment, truth table, static characteristics)',
    summary: 'Two D flip-flops: on a rising CLOCK edge Q takes the level of DATA; SET or RESET high act at once (both high: Q and Q̄ both high). With Q̄ fed back to DATA a flip-flop toggles (divides by 2). Supply 3–18 V.',
    keywords: ['4013', 'cd4013', 'd flip-flop', 'flip flop', 'flip-flop', 'toggle', 'divide by 2', 'frequency divider', 'latch', 'cmos', '4000 series', 'logic'],
  },
  {
    key: 'cd4093',
    part: 'CD4093B',
    title: 'CD4093B Quad Schmitt NAND',
    family: 'logic',
    dip: 14,
    // TI CD4093B, terminal assignment, top view (gates A–D).
    pins: {
      '1': 'A1', '2': 'B1', '3': 'Y1', '4': 'Y2', '5': 'A2', '6': 'B2', '7': 'VSS',
      '8': 'A3', '9': 'B3', '10': 'Y3', '11': 'Y4', '12': 'A4', '13': 'B4', '14': 'VDD',
    },
    blockNames: {
      '1': 'A1', '2': 'B1', '3': 'Y1', '4': 'Y2', '5': 'A2', '6': 'B2', '7': 'VSS',
      '8': 'A3', '9': 'B3', '10': 'Y3', '11': 'Y4', '12': 'A4', '13': 'B4', '14': 'VDD',
    },
    binding: {
      model: 'logic',
      pins: { vdd: '14', vss: '7', a1: '1', b1: '2', a2: '5', b2: '6', a3: '8', b3: '9', a4: '12', b4: '13', y1: '3', y2: '4', y3: '10', y4: '11' },
    },
    vp: '14',
    vn: '7',
    source: 'TI CD4093B datasheet (terminal assignment, hysteresis characteristics, static characteristics)',
    summary: 'Four two-input NAND gates with Schmitt-trigger inputs (typical thresholds at 5 V: rising 2.9 V, falling 1.9 V; inputs tied together 3.3 V / 2.3 V). One gate with an RC makes an oscillator. Supply 3–18 V.',
    keywords: ['4093', 'cd4093', 'schmitt trigger', 'schmitt', 'nand', 'nand gate', 'gate', 'oscillator', 'hysteresis', 'debounce', 'cmos', '4000 series', 'logic'],
  },
  {
    key: 'hc595',
    part: 'SN74HC595',
    title: '74HC595 8-Bit Shift Register',
    family: 'logic',
    dip: 16,
    // TI SN74HC595 (SCLS041J), N (PDIP) package, top view.
    pins: {
      '1': 'QB', '2': 'QC', '3': 'QD', '4': 'QE', '5': 'QF', '6': 'QG', '7': 'QH', '8': 'GND',
      '9': 'QH′', '10': 'SRCLR̄', '11': 'SRCLK', '12': 'RCLK', '13': 'OĒ', '14': 'SER', '15': 'QA', '16': 'VCC',
    },
    blockNames: {
      '1': 'QB', '2': 'QC', '3': 'QD', '4': 'QE', '5': 'QF', '6': 'QG', '7': 'QH', '8': 'GND',
      '9': 'QH′', '10': 'SRCLR̄', '11': 'SRCLK', '12': 'RCLK', '13': 'OĒ', '14': 'SER', '15': 'QA', '16': 'VCC',
    },
    binding: {
      model: 'logic',
      pins: { vdd: '16', vss: '8', ser: '14', srclk: '11', rclk: '12', srclr: '10', oe: '13', qa: '15', qb: '1', qc: '2', qd: '3', qe: '4', qf: '5', qg: '6', qh: '7', qh2: '9' },
    },
    vp: '16',
    vn: '8',
    source: 'TI SN74HC595 datasheet SCLS041J (N package pinout, function table, logic diagram, electrical characteristics)',
    summary: 'Serial-in, parallel-out: each rising SRCLK shifts SER into QA; a rising RCLK copies the shift register to the outputs QA–QH (storage register); SRCLR̄ low clears the shift register; OĒ high turns the outputs off. Supply 2–6 V (not 9 V).',
    keywords: ['595', '74hc595', 'hc595', 'shift register', 'serial to parallel', 'latch', 'storage register', '74hc', 'cmos', 'logic'],
  },
];
