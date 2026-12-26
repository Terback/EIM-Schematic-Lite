// V2.2.0 "Digital Circuits & Logic" examples (src/sim/examples/digital.ts, files 45 … 54): both
// views of every pair are driven through the same scenarios (button presses, switch positions,
// transient runs) and compared with values worked out here from first principles: the NE555
// timing formulas, the CD4017B / CD4026B / CD4013B / 74HC595 function tables as printed in the
// TI datasheets, RC charging with the CD4093B datasheet thresholds, and LED currents solved by hand
// (bisection) from the datasheet-fitted driver and LED parameters. The pinned display texts live in
// examples.test.ts / library.test.ts; nothing here is copied from a simulation run.
import '../persistence/serialize';
import { describe, expect, it } from 'vitest';
import type { ComponentInstance, SchematicDoc, SymbolDef } from '../types';
import { resolveSymbol } from '../library/registry';
import { isBreadboard } from '../library/breadboard';
import { pinWorldPositions } from '../editor/geometry/bounds';
import { instancePins } from '../editor/geometry/leads';
import { parseProject, serializeProject } from '../persistence/serialize';
import { DEFAULT_SETTINGS } from '../store/editorStore';
import { simulateDc } from './analyze';
import { measure, probeTrace, simulateTran, type TranRun } from './transient';
import { valueAt } from './ui/plot';
import { CMOS4000_SRC, CD4093_SCHMITT, HC_SRC, LED_VF, SEG7_VF, ledParams, seg7Params } from './models/catalog';
import { VT } from './engine/dc';
import { digitalParts } from './examples/digital';
import type { Example } from './examples/build';
import { MEGO, ZOOLARK } from './testSymbols';

const OFFICIAL: Record<string, SymbolDef> = { [MEGO.id]: MEGO, [ZOOLARK.id]: ZOOLARK };
const gs = (doc: SchematicDoc) => ((sid: string) => doc.symbols[sid] ?? OFFICIAL[sid] ?? resolveSymbol(sid)) as (sid: string) => SymbolDef;
const parts = digitalParts();
const views = (key: string) => [['schematic', parts[key].schematic], ['breadboard', parts[key].breadboard]] as const;
const cid = (doc: SchematicDoc, ref: string) => doc.components.find((c) => c.ref === ref)!.id;

// ── Independent theory ──

const LN2 = Math.log(2);
/** NE555 astable: first high time (C from 0 to 2/3 Vcc), then high / low times (datasheet formulas). */
function ne555(r1: number, r2: number, c: number) {
  const tH = LN2 * (r1 + r2) * c;
  const tL = LN2 * r2 * c;
  return { first: Math.log(3) * (r1 + r2) * c, tH, tL, T: tH + tL, f144: 1.44 / ((r1 + 2 * r2) * c) };
}
/** Linear interpolation in a datasheet table by supply voltage. */
const at = <T extends { v: number }>(table: T[], v: number, key: keyof T): number => {
  if (v <= table[0].v) return table[0][key] as number;
  for (let k = 1; k < table.length; k++) {
    if (v <= table[k].v) {
      const f = (v - table[k - 1].v) / (table[k].v - table[k - 1].v);
      return (table[k - 1][key] as number) + ((table[k][key] as number) - (table[k - 1][key] as number)) * f;
    }
  }
  return table[table.length - 1][key] as number;
};
/**
 * LED current from a logic output at supply vdd through resistor r, solved by bisection:
 * vdd = drop(I) + I·r + VF(I), with the output drop of the datasheet fit
 * (I = Isat·tanh(ΔV / (Ron·Isat))) and the diode equation of the LED.
 */
function ledCurrent(vdd: number, r: number, drive: { v: number; ron: number; isat: number }[], led: { is: number; n: number; rs: number }, extra = (i: number) => 0 * i) {
  const ron = at(drive, vdd, 'ron');
  const isat = at(drive, vdd, 'isat');
  const drop = (i: number) => (Number.isFinite(isat) ? ron * isat * Math.atanh(Math.min(i / isat, 0.999999)) : i * ron);
  const vf = (i: number) => i * led.rs + led.n * VT * Math.log(i / led.is + 1);
  let lo = 1e-9;
  let hi = Math.min(vdd / r, Number.isFinite(isat) ? isat * 0.999 : vdd / r);
  for (let k = 0; k < 200; k++) {
    const m = (lo + hi) / 2;
    if (drop(m) + m * r + vf(m) + extra(m) > vdd) hi = m;
    else lo = m;
  }
  return (lo + hi) / 2;
}
/** 1N4148 forward voltage (catalog SPICE parameters: Is 2.52 nA, N 1.752, Rs 0.568 Ω). */
const d4148 = (i: number) => i * 0.568 + 1.752 * VT * Math.log(i / 2.52e-9 + 1);

/** Seven-segment patterns of the CD4026B (datasheet display: 6 with a tail, 7 = a b c, 9 with a tail). */
const DIGITS: Record<number, string> = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
/** Segment resistor of each segment in both views (R10 … R16 = a … g). */
const SEG_R: Record<string, string> = { a: 'R10', b: 'R11', c: 'R12', d: 'R13', e: 'R14', f: 'R15', g: 'R16' };

// ── Scenario helpers ──

/** A DC session that keeps the digital state between solves, as the running simulator does. */
function session(doc0: SchematicDoc) {
  let doc = doc0;
  let digital: Map<string, number> | undefined;
  const solve = (pressed: string[] = []) => {
    const r = simulateDc(doc, gs(doc), { pressed: new Set(pressed.map((ref) => cid(doc, ref))) }, { digital });
    expect(r.ok).toBe(true);
    expect(r.diagnostics.filter((d) => d.severity !== 'info').map((d) => d.message)).toEqual([]);
    if (r.digital) digital = r.digital;
    return r;
  };
  let last = solve();
  return {
    get last() {
      return last;
    },
    /** Press and release a push button. */
    press(ref: string) {
      solve([ref]);
      last = solve();
      return last;
    },
    /** Change a component's settings (a persistent, undoable edit in the editor). */
    config(ref: string, cfg: NonNullable<ComponentInstance['config']>) {
      doc = { ...doc, components: doc.components.map((c) => (c.ref === ref ? { ...c, config: { ...c.config, ...cfg } } : c)) };
      last = solve();
      return last;
    },
    /** Current through a part (A, signed as the part's first pin → second). */
    i(ref: string) {
      return Math.abs(last.parts.get(cid(doc, ref))?.i ?? 0);
    },
    seg() {
      return last.parts.get(cid(doc, 'DS1'))!.segments!;
    },
  };
}

const lit = (segs: Record<string, number>) => Object.entries(segs).filter(([, b]) => b > 0.2).map(([s]) => s).sort().join('');
const sorted = (s: string) => [...s].sort().join('');

/** Current of a part over a transient run. */
const iTrace = (run: TranRun, doc: SchematicDoc, ref: string) => probeTrace(run, { id: 'i', kind: 'current', component: cid(doc, ref) })!.y;
const vTrace = (run: TranRun, doc: SchematicDoc, ref: string, pin: string) => probeTrace(run, { id: 'v', kind: 'voltage', component: cid(doc, ref), pin })!.y;
const iAt = (run: TranRun, doc: SchematicDoc, ref: string, t: number) => Math.abs(valueAt(run.tran!.t, iTrace(run, doc, ref), t));

function runTran(ex: Example) {
  const run = simulateTran(ex.doc, gs(ex.doc));
  expect(run.ok).toBe(true);
  expect(run.diagnostics.filter((d) => d.severity !== 'info').map((d) => d.message)).toEqual([]);
  return run;
}
/** Middle of counting slot k (k = 0 before the first rising edge of the NE555 output). */
const slot = (k: number, t: ReturnType<typeof ne555>) => (k === 0 ? t.first / 2 : t.first + t.tL + (k - 1) * t.T + t.T / 2);

// ── Layout rules every build follows ──

describe('Digital examples: breadboard builds', () => {
  it.each(Object.keys(parts))('%s uses every hole once and the schematic has no breadboard parts', (key) => {
    const b = parts[key].breadboard.doc;
    const getSym = gs(b);
    const holes = new Set<string>();
    for (const c of b.components) if (isBreadboard(getSym(c.symbolId))) for (const p of pinWorldPositions(c, getSym(c.symbolId))) holes.add(`${Math.round(p.x)},${Math.round(p.y)}`);
    const users = new Map<string, string[]>();
    const add = (x: number, y: number, who: string) => {
      const k = `${Math.round(x)},${Math.round(y)}`;
      if (holes.has(k)) users.set(k, [...(users.get(k) ?? []), who]);
    };
    for (const c of b.components) {
      const sym = getSym(c.symbolId);
      if (isBreadboard(sym)) continue;
      const ids = instancePins(c, sym).map((p) => p.id);
      pinWorldPositions(c, sym).forEach((p, i) => add(p.x, p.y, `${c.ref}.${ids[i]}`));
    }
    for (const w of b.wires) {
      add(w.a.x, w.a.y, `${w.id}:a`);
      add(w.b.x, w.b.y, `${w.id}:b`);
    }
    expect([...users.values()].filter((u) => u.length > 1)).toEqual([]);
    const s = parts[key].schematic.doc;
    expect(s.components.filter((c) => c.symbolId.startsWith('bb-'))).toEqual([]);
  });

  it.each(Object.keys(parts))('%s survives save and load unchanged', (key) => {
    for (const [, ex] of views(key)) {
      const save = (d: SchematicDoc) => serializeProject(d, DEFAULT_SETTINGS, null).replace(/"savedAt": "[^"]*",/, '');
      const text = serializeProject(ex.doc, DEFAULT_SETTINGS, null);
      // Same content (key order may differ: the loader writes known fields in its own order).
      expect(JSON.parse(save(parseProject(text).doc))).toEqual(JSON.parse(save(ex.doc)));
    }
  });
});

// ── 1. Three LED Sequencer ──

describe('Three LED Sequencer (NE555 + CD4017B)', () => {
  const t = ne555(10e3, 68e3, 4.7e-6);
  it.each(views('sequencer'))('%s: clock, order red → yellow → green, three-step cycle, LED current', (_v, ex) => {
    const run = runTran(ex);
    const tt = run.tran!.t;
    const clk = measure(tt, vTrace(run, ex.doc, 'U1', '3'), 1).frequency;
    // 1.44 / ((R1 + 2 R2) C) is the datasheet's rounded formula; ln 2 gives the exact ideal value.
    expect(Math.abs(clk - 1 / t.T) / (1 / t.T)).toBeLessThan(0.01);
    expect(Math.abs(clk - t.f144) / t.f144).toBeLessThan(0.02);
    const order = ['D1', 'D2', 'D3'];
    for (let k = 0; k < 5; k++) {
      const tm = slot(k, t);
      if (tm > tt[tt.length - 1]) break;
      order.forEach((d, j) => (j === k % 3 ? expect(iAt(run, ex.doc, d, tm)).toBeGreaterThan(1e-3) : expect(iAt(run, ex.doc, d, tm)).toBeLessThan(1e-6)));
    }
    // Q3 → RESET: a full cycle is three clock periods.
    const green = measure(tt, iTrace(run, ex.doc, 'D3'), 1).frequency;
    expect(green).toBeCloseTo(clk / 3, 2);
    const iRed = ledCurrent(9, 1e3, CMOS4000_SRC, ledParams(LED_VF.Red));
    expect(Math.abs(measure(tt, iTrace(run, ex.doc, 'D1')).max - iRed) / iRed).toBeLessThan(0.01);
  });
});

// ── 2. Ten LED Chaser ──

describe('Ten LED Chaser (NE555 + CD4017B)', () => {
  const t = ne555(1e3, 33e3, 4.7e-6);
  it.each(views('chaser'))('%s: ten LEDs in turn, CARRY OUT at f / 10', (_v, ex) => {
    const run = runTran(ex);
    const tt = run.tran!.t;
    const clk = measure(tt, vTrace(run, ex.doc, 'U1', '3'), 1).frequency;
    expect(Math.abs(clk - t.f144) / t.f144).toBeLessThan(0.02);
    for (let k = 0; k < 12; k++) {
      const tm = slot(k, t);
      for (let j = 0; j < 10; j++) {
        const i = iAt(run, ex.doc, `D${j + 1}`, tm);
        if (j === k % 10) expect(i, `slot ${k} D${j + 1}`).toBeGreaterThan(1e-3);
        else expect(i, `slot ${k} D${j + 1}`).toBeLessThan(1e-6);
      }
    }
    const carry = measure(tt, vTrace(run, ex.doc, 'U2', '12'), 0.5).frequency;
    expect(carry).toBeCloseTo(clk / 10, 2);
  });
});

// ── 3. Traffic Light Controller ──

describe('Traffic Light Controller (NE555 + CD4017B)', () => {
  const t = ne555(10e3, 68e3, 4.7e-6);
  it.each(views('traffic'))('%s: red 5 T, green 4 T, yellow 1 T', (_v, ex) => {
    const run = runTran(ex);
    const end = run.tran!.t[run.tran!.t.length - 1];
    // Count k: red while CARRY OUT is high (k = 0 … 4), green for Q5 … Q8, yellow for Q9.
    for (let k = 0; slot(k, t) < end; k++) {
      const n = k % 10;
      const want = n < 5 ? 'D1' : n < 9 ? 'D3' : 'D2';
      for (const d of ['D1', 'D2', 'D3']) {
        const i = iAt(run, ex.doc, d, slot(k, t));
        if (d === want) expect(i, `count ${k} ${d}`).toBeGreaterThan(1e-3);
        else expect(i, `count ${k} ${d}`).toBeLessThan(1e-6);
      }
    }
    // Green: the output drives through a 1N4148 before the 1 kΩ and the green LED.
    const iGreen = ledCurrent(9, 1e3, CMOS4000_SRC, ledParams(LED_VF.Green), d4148);
    expect(Math.abs(iAt(run, ex.doc, 'D3', slot(6, t)) - iGreen) / iGreen).toBeLessThan(0.01);
  });
});

// ── 4. Push Button Digital Counter ──

describe('Push Button Digital Counter (CD4093B debounce + CD4026B)', () => {
  it.each(views('pushCounter'))('%s: every press advances the digit 0 … 9 and rolls over', (_v, ex) => {
    const s = session(ex.doc);
    expect(lit(s.seg())).toBe(sorted(DIGITS[0]));
    for (let n = 1; n <= 12; n++) {
      s.press('S1');
      expect(lit(s.seg()), `after ${n} presses`).toBe(sorted(DIGITS[n % 10]));
    }
    // Each lit segment: (9 V − VF) through 1 kΩ and the CD4026B output (SC56-11EWA, 1.9 V at 10 mA).
    const iSeg = ledCurrent(9, 1e3, CMOS4000_SRC, seg7Params());
    for (const sg of DIGITS[2]) expect(Math.abs(s.i(SEG_R[sg]) - iSeg) / iSeg).toBeLessThan(0.01);
    for (const sg of 'cf') expect(s.i(SEG_R[sg])).toBeLessThan(1e-6);
    expect(SEG7_VF).toBe(1.9);
  });

  it('the debounce node crosses the tied-input Schmitt threshold well inside a press', () => {
    // Pressed: C5 charges from 0 towards 9 V · R7 / (R6 + R7) with τ = (R6 ∥ R7) C5.
    const vth = (9 * 100e3) / 110e3;
    const tau = ((10e3 * 100e3) / 110e3) * 1e-6;
    const vp = at(CD4093_SCHMITT, 9, 'vpTied');
    const vn = at(CD4093_SCHMITT, 9, 'vnTied');
    const tPress = tau * Math.log(vth / (vth - vp));
    // Released: C5 discharges through R7 alone, τ = R7 C5, down to VN.
    const tRelease = 100e3 * 1e-6 * Math.log(vth / vn);
    expect(tPress).toBeGreaterThan(5e-3);
    expect(tPress).toBeLessThan(20e-3);
    expect(tRelease).toBeGreaterThan(20e-3);
  });
});

// ── 5. Automatic Digital Counter ──

describe('Automatic Digital Counter (NE555 + CD4026B)', () => {
  const t = ne555(10e3, 68e3, 2.2e-6);
  it.each(views('autoCounter'))('%s: the display counts 0 … 9 at the NE555 rate', (_v, ex) => {
    const run = runTran(ex);
    const tt = run.tran!.t;
    const clk = measure(tt, vTrace(run, ex.doc, 'U1', '3'), 1).frequency;
    expect(Math.abs(clk - t.f144) / t.f144).toBeLessThan(0.02);
    for (let k = 0; slot(k, t) < tt[tt.length - 1] - t.T; k++) {
      const on = Object.keys(SEG_R).filter((sg) => iAt(run, ex.doc, SEG_R[sg], slot(k, t)) > 1e-3).join('');
      expect(on, `count ${k}`).toBe(sorted(DIGITS[k % 10]));
    }
    const carry = measure(tt, vTrace(run, ex.doc, 'U3', '5'), 1).frequency;
    expect(carry).toBeCloseTo(clk / 10, 2);
  });
});

// ── 6. Push Button Toggle ──

describe('Push Button Toggle (CD4013B)', () => {
  it.each(views('toggle'))('%s: each press toggles the LED', (_v, ex) => {
    const s = session(ex.doc);
    expect(s.i('D1')).toBeLessThan(1e-6);
    const iRed = ledCurrent(9, 1e3, CMOS4000_SRC, ledParams(LED_VF.Red));
    for (let n = 1; n <= 5; n++) {
      s.press('S1');
      if (n % 2) expect(Math.abs(s.i('D1') - iRed) / iRed, `press ${n}`).toBeLessThan(0.01);
      else expect(s.i('D1'), `press ${n}`).toBeLessThan(1e-6);
    }
  });
});

// ── 7. Clock Frequency Divider ──

describe('Clock Frequency Divider (CD4013B + Zoolark)', () => {
  it.each(views('clockDivider'))('%s: Q1 = f / 2, Q2 = f / 4', (_v, ex) => {
    const run = runTran(ex);
    const tt = run.tran!.t;
    const f = 1000;
    expect(measure(tt, vTrace(run, ex.doc, 'U2', '3'), 2e-3).frequency).toBeCloseTo(f, 0);
    expect(Math.abs(measure(tt, vTrace(run, ex.doc, 'U2', '1'), 2e-3).frequency - f / 2) / (f / 2)).toBeLessThan(1e-3);
    expect(Math.abs(measure(tt, vTrace(run, ex.doc, 'U2', '13'), 2e-3).frequency - f / 4) / (f / 4)).toBeLessThan(1e-3);
    // Q1 changes only on rising clock edges: it is constant through every clock-low half period.
    const clk = vTrace(run, ex.doc, 'U2', '3');
    const q1 = vTrace(run, ex.doc, 'U2', '1');
    for (let k = 3; k < 9; k++) {
      const a = valueAt(tt, q1, k * 1e-3 + 0.55e-3);
      const b = valueAt(tt, q1, k * 1e-3 + 0.95e-3);
      expect(valueAt(tt, clk, k * 1e-3 + 0.75e-3)).toBeLessThan(0.1);
      expect(Math.abs(a - b)).toBeLessThan(0.01);
    }
  });
});

// ── 8. Schmitt Trigger Oscillator ──

describe('Schmitt Trigger Oscillator (CD4093B + Zoolark)', () => {
  it.each(views('schmitt'))('%s: thresholds and frequency from the RC equations', (_v, ex) => {
    const run = runTran(ex);
    const tt = run.tran!.t;
    const vp = at(CD4093_SCHMITT, 5, 'vpTied');
    const vn = at(CD4093_SCHMITT, 5, 'vnTied');
    const cap = measure(tt, vTrace(run, ex.doc, 'U2', '1'), 2e-3);
    expect(Math.abs(cap.max - vp)).toBeLessThan(0.02);
    expect(Math.abs(cap.min - vn)).toBeLessThan(0.02);
    // The Zoolark CH1 input (1 MΩ) loads the capacitor: Thevenin 5 V · 1M / 1.1M through 100k ∥ 1M.
    const vth = (5 * 1e6) / 1.1e6;
    const tau = ((100e3 * 1e6) / 1.1e6) * 10e-9;
    const T = tau * Math.log((vth - vn) / (vth - vp)) + tau * Math.log(vp / vn);
    const f = measure(tt, vTrace(run, ex.doc, 'U2', '3'), 2e-3).frequency;
    expect(Math.abs(f - 1 / T) * T).toBeLessThan(0.01);
    // Without the scope load the frequency would be higher (unloaded τ = 1 ms).
    const T0 = 1e-3 * (Math.log((5 - vn) / (5 - vp)) + Math.log(vp / vn));
    expect(1 / T0).toBeGreaterThan(f);
  });
});

// ── 9 / 10. 74HC595 shift and memory registers ──

/** Data switch: schematic SPDT throw '2' = +5V; breadboard slide 'left' = +5V. */
const dataCfg = (view: string, high: boolean) => (view === 'schematic' ? { switchThrow: high ? '2' : '3' } : { switchPosition: high ? 'left' : 'right' }) as NonNullable<ComponentInstance['config']>;
/** OE switch: schematic throw '2' = GND (enabled); breadboard 'left' = GND. */
const oeCfg = (view: string, enabled: boolean) => (view === 'schematic' ? { switchThrow: enabled ? '2' : '3' } : { switchPosition: enabled ? 'left' : 'right' }) as NonNullable<ComponentInstance['config']>;
const LEDS = ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8'];

describe('8-bit LED Shift Register (74HC595)', () => {
  it.each(views('shift'))('%s: bits shift in on CLOCK and appear only on LATCH', (view, ex) => {
    const s = session(ex.doc);
    const leds = () => LEDS.map((d) => (s.i(d) > 1e-3 ? '1' : s.i(d) < 1e-6 ? '0' : '?')).join('');
    expect(leds()).toBe('00000000');
    // Reference model from the datasheet function table: SRCLK ↑ shifts SER into QA, QA → QB …;
    // RCLK ↑ copies the shift register into the storage register that drives the outputs.
    const bits = [1, 0, 1, 1, 0, 0, 1, 0, 1, 1];
    let shift = [0, 0, 0, 0, 0, 0, 0, 0];
    let shown = '00000000';
    for (const b of bits) {
      s.config('SW1', dataCfg(view, b === 1));
      s.press('S1');
      shift = [b, ...shift.slice(0, 7)];
      expect(leds(), 'shifting does not change the outputs').toBe(shown);
      s.press('S2');
      shown = shift.join('');
      expect(leds()).toBe(shown);
    }
    // LED current: 5 V through the HC output, 470 Ω and a red LED.
    const iOn = ledCurrent(5, 470, HC_SRC, ledParams(LED_VF.Red));
    expect(Math.abs(s.i('D1') - iOn) / iOn).toBeLessThan(0.01);
  });
});

describe('LED Memory Register (74HC595)', () => {
  it.each(views('memory'))('%s: storage holds while shifting; OE blanks, CLEAR empties the shift register', (view, ex) => {
    const s = session(ex.doc);
    const leds = () => LEDS.map((d) => (s.i(d) > 1e-3 ? '1' : s.i(d) < 1e-6 ? '0' : '?')).join('');
    for (const b of [1, 1, 0, 1]) {
      s.config('SW1', dataCfg(view, b === 1));
      s.press('S1');
    }
    s.press('S2');
    expect(leds()).toBe('10110000');
    // New bits shift in behind the stored pattern without disturbing it.
    s.config('SW1', dataCfg(view, false));
    s.press('S1');
    s.press('S1');
    expect(leds()).toBe('10110000');
    // OE high: the outputs go high-impedance (LEDs off), the stored pattern stays.
    s.config('SW2', oeCfg(view, false));
    expect(leds()).toBe('00000000');
    s.config('SW2', oeCfg(view, true));
    expect(leds()).toBe('10110000');
    // CLEAR empties the shift register only; LATCH then shows the empty register.
    s.press('S3');
    expect(leds()).toBe('10110000');
    s.press('S2');
    expect(leds()).toBe('00000000');
  });
});
