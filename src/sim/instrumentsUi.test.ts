// V2 Milestone 5 (editor side): live instrument displays, Zoolark's oscilloscope screen and
// viewer channels, and the simulated-state artwork of switches. All editor-only: exports and
// Design Mode never pass these hooks, so their output is unchanged.
import '../persistence/serialize';
import { describe, expect, it } from 'vitest';
import type { InstrumentConfig } from '../types';
import { MEGO, VEGO, ZOOLARK } from './testSymbols';
import { circuit, getSym, id, type CircuitBuilder } from './testkit';
import { simulateDc } from './analyze';
import { simulateTran } from './transient';
import { simBody, simLive } from './ui/simArtwork';
import { readingText } from './instrumentReadings';
import { niceUp, readoutF, readoutV, scopeScreen, scopeView, timeLabel, voltsLabel } from './ui/scopeScreen';
import { scopeProbes, SCOPE_PREFIX } from './ui/scopeProbes';
import { renderScene } from '../editor/renderer/scene';
import { THEMES } from '../editor/renderer/themes';
import { SIM_STATE_BODIES } from '../library/builtin/symbols';

const place = (b: CircuitBuilder, sym: string, ref: string, config: InstrumentConfig) => b.part(sym, ref, '', { config });
const comp = (b: CircuitBuilder, ref: string) => b.doc.components.find((c) => c.id === id(ref))!;

describe('switch artwork while simulating (editor only)', () => {
  const b = circuit();
  b.part('switch_spst', 'S1', '', { config: { switchClosed: true } }).part('switch_spdt', 'S2', '', { config: { switchThrow: '3' } }).part('pushbutton', 'S3', '');
  const theme = THEMES.monochrome;
  it('closed SPST, SPDT on 3 and a pressed button get their state bodies', () => {
    expect(simBody(comp(b, 'S1'), getSym('switch_spst'), new Set())).toBe(SIM_STATE_BODIES.spstClosed);
    expect(simBody(comp(b, 'S2'), getSym('switch_spdt'), new Set())).toBe(SIM_STATE_BODIES.spdtThrow3);
    expect(simBody(comp(b, 'S3'), getSym('pushbutton'), new Set())).toBeNull();
    expect(simBody(comp(b, 'S3'), getSym('pushbutton'), new Set([id('S3')]))).toBe(SIM_STATE_BODIES.buttonPressed);
  });
  it('an edited definition keeps its own artwork', () => {
    const sym = { ...getSym('switch_spst'), body: '<circle r="3"/>' };
    expect(simBody(comp(b, 'S1'), sym, new Set())).toBeNull();
  });
  it('renderScene without the hook (exports, Design Mode) is unchanged; with it the closed lever is drawn', () => {
    const plain = renderScene(b.doc, { theme, getSym });
    const again = renderScene(b.doc, { theme, getSym, simBody: () => null });
    expect(again).toBe(plain);
    const live = renderScene(b.doc, { theme, getSym, simBody: (c, sym) => simBody(c, sym, new Set()) });
    expect(live).not.toBe(plain);
    expect(live).toContain(SIM_STATE_BODIES.spstClosed);
    expect(plain).not.toContain(SIM_STATE_BODIES.spstClosed);
  });
});

describe('live instrument displays', () => {
  const meter = (mode: InstrumentConfig['measurementMode'], r = '1k') => {
    const b = circuit();
    place(b, MEGO.id, 'U1', { outputVoltage: 5 });
    place(b, VEGO.id, 'M1', { measurementMode: mode });
    b.part('resistor_us', 'R1', r).part('resistor_us', 'R2', '1k');
    b.net('A', 'U1.terminal-1', 'R1.1', 'M1.right-terminal').net('M', 'R1.2', 'R2.1').net('GND', 'U1.terminal-2', 'R2.2', 'M1.center-terminal');
    return b;
  };
  it('VEGO shows the simulated voltage', () => {
    const b = meter('V');
    const r = simulateDc(b.doc, getSym);
    const live = simLive(comp(b, 'M1'), VEGO, r, null, new Set());
    expect(live?.config).toEqual({ showReading: true, displayReading: '5.000' });
    expect([readingText(9), readingText(0.0025), readingText(-1.2345), readingText(6900.0001), readingText(1e-12), readingText(-0.00001)]).toEqual(['9.000', '0.002500', '-1.234', '6900', '0.000', '-0.00001000']);
  });
  it('VEGO in Ω on a powered circuit shows idle dashes (no reading)', () => {
    const b = meter('Ω');
    const r = simulateDc(b.doc, getSym);
    expect(simLive(comp(b, 'M1'), VEGO, r, null, new Set())?.config).toEqual({ showReading: false });
  });
  it('VEGO over range shows OL; the LCD itself decides (4 digits)', () => {
    const b = circuit();
    place(b, MEGO.id, 'U1', { outputVoltage: 5 });
    place(b, VEGO.id, 'M1', { measurementMode: 'mA' });
    b.net('A', 'U1.terminal-1', 'M1.right-terminal').net('GND', 'U1.terminal-2', 'M1.center-terminal');
    const r = simulateDc(b.doc, getSym);
    const live = simLive(comp(b, 'M1'), VEGO, r, null, new Set())!;
    expect(live.config?.showReading).toBe(true);
    const svg = renderScene(b.doc, { theme: THEMES.monochrome, getSym, simLive: (c, sym) => simLive(c, sym, r, null, new Set()) });
    const plain = renderScene(b.doc, { theme: THEMES.monochrome, getSym });
    expect(svg).not.toBe(plain);
  });
  it('MEGO switched off: dark display; on: its own display', () => {
    const b = meter('V');
    const r = simulateDc(b.doc, getSym, { off: new Set([id('U1')]) });
    expect(simLive(comp(b, 'U1'), MEGO, r, null, new Set([id('U1')]))).toEqual({ display: '' });
    expect(simLive(comp(b, 'U1'), MEGO, r, null, new Set())).toBeNull();
  });
});

describe("Zoolark's oscilloscope screen", () => {
  const lowpass = (mode: InstrumentConfig['instrumentMode']) => {
    const b = circuit();
    place(b, ZOOLARK.id, 'Z1', { instrumentMode: mode, waveform: 'sine', amplitude: '2', frequency: '1', frequencyUnit: 'kHz', dcOffset: '0' });
    b.part('resistor_us', 'R1', '1k').part('capacitor', 'C1', '159.155n');
    b.net('W', 'Z1.wav', 'R1.1', 'Z1.ch1').net('OUT', 'R1.2', 'C1.1', 'Z1.ch2').net('GND', 'Z1.gnd', 'C1.2', 'Z1.gnd-ch1', 'Z1.gnd-ch2');
    b.doc = { ...b.doc, simSetup: { analysis: 'tran', stop: 10e-3 } };
    return b;
  };
  it('labels and scales', () => {
    expect(niceUp(0.00034)).toBeCloseTo(0.0005, 12);
    expect(niceUp(1)).toBe(1);
    expect(voltsLabel(0.5)).toBe('500mV');
    expect(voltsLabel(2)).toBe('2V');
    expect(timeLabel(200e-6)).toBe('200us');
    expect(timeLabel(5e-3)).toBe('5ms');
    expect(timeLabel(0)).toBe('DC');
    expect(readoutV(1.2)).toBe('1.20V');
    expect(readoutV(-0.0001)).toBe('0.000V');
    expect(readoutF(5000)).toBe('5k');
    expect(readoutF(NaN)).toBe('--');
  });
  it('time base ≈ 3 periods of the generator, V/div fits both channels, triggered on CH1', () => {
    const b = lowpass('oscilloscope');
    const run = simulateTran(b.doc, getSym);
    // Any result with the Zoolark's readings tells which channels are connected.
    const res = simulateDc(b.doc, getSym);
    const v = scopeView(id('Z1'), res, run, 1e-3)!;
    expect(v.tdiv).toBeCloseTo(0.5e-3, 12); // 3 ms / 6 div → 0.5 ms
    expect(v.vdiv).toBe(2); // ±2 V peak: 1 V/div would fill the screen exactly (no headroom)
    expect(v.ch1!.max).toBeCloseTo(2, 2);
    expect(v.ch2!.max).toBeCloseTo(2 * Math.SQRT1_2, 2);
    expect(v.ch1!.frequency).toBeCloseTo(1000, -1);
    // Triggered: the window starts at a rising mid-level crossing of CH1 (sin = 0, rising).
    expect(Math.abs(Math.sin(2 * Math.PI * 1000 * v.t0))).toBeLessThan(0.02);
    const svg = scopeScreen(ZOOLARK.instrument!.display, v, false);
    expect(svg).toContain('data-scope-trace="ch1"');
    expect(svg).toContain('data-scope-trace="ch2"');
    expect(svg).toContain('500us');
    expect(svg).toContain('>2V<');
  });
  it('simLive draws the scope only in Oscilloscope mode', () => {
    for (const mode of ['oscilloscope', 'function-generator'] as const) {
      const b = lowpass(mode);
      const run = simulateTran(b.doc, getSym);
      const res = simulateDc(b.doc, getSym);
      const live = simLive(comp(b, 'Z1'), ZOOLARK, res, run, new Set());
      if (mode === 'oscilloscope') expect(live?.extra).toContain('data-zoolark-scope="tran"');
      else expect(live).toBeNull();
    }
  });
  it('without simulated data the screen says so (never the illustrative waveform)', () => {
    const b = lowpass('oscilloscope');
    const z = comp(b, 'Z1');
    const none = simLive(z, ZOOLARK, null, null, new Set())!;
    expect(none.extra).toContain('data-zoolark-scope="none"');
    expect(none.extra).toContain('NO DATA');
    expect(none.extra).toContain('no simulation result');
    expect(none.extra).not.toContain('data-scope-trace');
    // A Zoolark that is not part of the simulated circuit.
    const lone = circuit();
    place(lone, ZOOLARK.id, 'Z1', { instrumentMode: 'oscilloscope' });
    lone.part('vsource_dc', 'V1', '3V').part('resistor_us', 'R1', '1k').net('A', 'V1.+', 'R1.1').net('GND', 'V1.-', 'R1.2');
    const res = simulateDc(lone.doc, getSym);
    expect(simLive(comp(lone, 'Z1'), ZOOLARK, res, null, new Set())!.extra).toContain('not simulated');
    // A failed transient run.
    const run = simulateTran(b.doc, getSym);
    expect(simLive(z, ZOOLARK, null, { ...run, ok: false, tran: null }, new Set())!.extra).toContain('simulation failed');
  });
  it('DC operating point: flat lines at the channel voltages', () => {
    const b = circuit();
    place(b, ZOOLARK.id, 'Z1', { instrumentMode: 'oscilloscope' });
    b.part('vsource_dc', 'V1', '3V');
    b.net('A', 'V1.+', 'Z1.ch1').net('GND', 'V1.-', 'Z1.gnd-ch1');
    const res = simulateDc(b.doc, getSym);
    const v = scopeView(id('Z1'), res, null)!;
    expect(v.t).toBeNull();
    expect(v.ch1!.y).toBeCloseTo(3, 6);
    expect(v.ch2).toBeUndefined();
    expect(v.vdiv).toBe(2);
  });
  it('viewer channels: one row per connected channel, never a document probe', () => {
    const b = lowpass('oscilloscope');
    const res = simulateDc(b.doc, getSym);
    const rows = scopeProbes(b.doc, getSym, res);
    expect(rows.map((r) => r.p.pin)).toEqual(['ch1', 'ch2']);
    expect(rows.every((r) => r.p.id.startsWith(SCOPE_PREFIX))).toBe(true);
    expect(b.doc.probes ?? []).toEqual([]);
  });
});
