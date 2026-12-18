// V2 Milestone 3: waveform viewer geometry, value entry, analysis settings and their persistence.
import { describe, expect, it } from 'vitest';
import { autoY, fmtT, step125, tracePath, valueAt } from './ui/plot';
import { formatQuantity, parseQuantity, storedWave, waveSummary } from './models/waves';
import { readWaveDraft, waveDraftOf } from './ui/WaveFields';
import { analysisOf, withSimSetup } from './setup';
import { updateProbe, toggleProbe } from './probes';
import { parseProject, parseSimSetup, serializeProject } from '../persistence/serialize';
import { DEFAULT_SETTINGS } from '../store/editorStore';
import { emptyDoc } from '../editor/tools/docOps';
import { circuit } from './testkit';

describe('waveform viewer geometry', () => {
  it('1-2-5 steps and automatic vertical scale', () => {
    expect(step125(0.3)).toBe(0.5);
    expect(step125(0.5)).toBe(0.5);
    expect(step125(0.51)).toBe(1);
    expect(step125(1.2e-6)).toBe(2e-6);
    const y = autoY(-1, 1);
    expect(y.div).toBe(0.5); // 2.2 / 8 = 0.275 → 0.5
    expect(y.center).toBe(0);
    const z = autoY(0, 5);
    expect(z.div).toBe(1);
    expect(z.center).toBe(2.5);
    expect(autoY(3, 3).div).toBeGreaterThan(0); // a flat line still gets a scale
    expect(autoY(0, 5, 2).div).toBe(2);
  });

  it('interpolates values between time points', () => {
    const t = Float64Array.from([0, 1, 3]);
    const y = Float64Array.from([0, 10, 30]);
    expect(valueAt(t, y, 0.5)).toBe(5);
    expect(valueAt(t, y, 2)).toBe(20);
    expect(valueAt(t, y, 3)).toBe(30);
    expect(valueAt(t, y, 4)).toBeNaN();
  });

  it('decimates to at most two points per pixel and keeps every peak', () => {
    const n = 100001;
    const t = new Float64Array(n);
    const y = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      t[k] = k / (n - 1);
      y[k] = k === 50000 ? 100 : Math.sin(k);
    }
    const d = tracePath(t, y, 0, 1, 200, (v) => -v);
    const pts = d.split(/[ML]/).filter(Boolean);
    expect(pts.length).toBeLessThanOrEqual(2 * 201);
    expect(d).toContain(' -100.0');
    // Few points: drawn as they are.
    expect(tracePath(Float64Array.from([0, 1]), Float64Array.from([0, 1]), 0, 1, 100, (v) => v)).toBe('M0.0 0.0L100.0 1.0');
  });

  it('time text', () => {
    expect(fmtT(2.5e-3)).toBe('2.5 ms');
    expect(fmtT(1e-6)).toBe('1 µs');
    expect(fmtT(-0.1)).toBe('−100 ms');
    expect(fmtT(12)).toBe('12 s');
  });
});

describe('value entry', () => {
  it.each([
    ['1k', 'Hz', 1000], ['1 kHz', 'Hz', 1000], ['2.5', 'V', 2.5], ['10m', 's', 0.01], ['10 ms', 's', 0.01], ['500u', 's', 5e-4],
    ['500µs', 's', 5e-4], ['1M', 'Hz', 1e6], ['1meg', 'Hz', 1e6], ['50 %', '%', 50], ['-3', 'V', -3], ['1e-3', 's', 1e-3], ['90°', '°', 90],
  ] as const)('“%s” (%s) = %d', (text, unit, v) => expect(parseQuantity(text, unit)).toBeCloseTo(v, 12));

  it.each([['', 'V'], ['abc', 'V'], ['1x', 'Hz'], ['1..2', 's']] as const)('“%s” is not a number', (text, unit) => expect(parseQuantity(text, unit)).toBeNull());

  it('formats field values back', () => {
    expect(formatQuantity(1000, 'Hz')).toBe('1k');
    expect(formatQuantity(0.0025, 's')).toBe('2.5m');
    expect(formatQuantity(50, '%')).toBe('50');
    expect(formatQuantity(0, 'V')).toBe('0');
  });

  it('dialog drafts: defaults, edits, errors; only non-default fields are stored', () => {
    const d = waveDraftOf('square', undefined);
    expect(d).toEqual({ amplitude: '1', offset: '0', frequency: '1k', duty: '50', delay: '0' });
    const r = readWaveDraft('square', { ...d, frequency: '50', duty: '25' });
    expect(r.ok && storedWave('square', r.wave)).toEqual({ frequency: 50, duty: 25 });
    expect(r.ok && waveSummary('square', storedWave('square', r.wave))).toBe('SQUARE 1 V 50 Hz 25 %');
    const bad = readWaveDraft('square', { ...d, duty: '120', frequency: 'x' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors[0]).toMatch(/Frequency/);
    expect(storedWave('sine', { amplitude: 1, frequency: 1000, offset: 0, phase: 0, delay: 0 })).toBeUndefined();
  });
});

describe('analysis settings and probe visibility are document data', () => {
  it('withSimSetup stores only non-default fields', () => {
    let doc = withSimSetup(emptyDoc(), { analysis: 'tran' });
    expect(doc.simSetup).toEqual({ analysis: 'tran' });
    expect(analysisOf(doc)).toBe('tran');
    doc = withSimSetup(doc, { stop: 0.02, start: 'zero' });
    expect(doc.simSetup).toEqual({ analysis: 'tran', stop: 0.02, start: 'zero' });
    doc = withSimSetup(doc, { analysis: 'dc', stop: undefined, start: 'op' });
    expect('simSetup' in doc).toBe(false);
  });

  it('simSetup, waveform settings and hidden probes survive save / load; bad setup values are dropped', () => {
    const b = circuit().part('vsource_sine', 'V1', 'SINE', { config: { wave: { amplitude: 2, frequency: 50 } } }).part('resistor_us', 'R1', '1k').net('IN', 'V1.+', 'R1.1').net('GND', 'V1.-', 'R1.2');
    let doc = withSimSetup(b.doc, { analysis: 'tran', stop: 0.1, maxStep: 1e-4, start: 'zero' });
    doc = toggleProbe(doc, { kind: 'voltage', component: 'c-R1', pin: '1' });
    doc = updateProbe(doc, doc.probes![0].id, { hidden: true });
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    expect(back.simSetup).toEqual({ analysis: 'tran', stop: 0.1, maxStep: 1e-4, start: 'zero' });
    expect(back.components.find((c) => c.id === 'c-V1')!.config).toEqual({ wave: { amplitude: 2, frequency: 50 } });
    expect(back.probes![0].hidden).toBe(true);
    expect(updateProbe(back, back.probes![0].id, { hidden: false }).probes![0]).not.toHaveProperty('hidden');
    expect(parseSimSetup({ analysis: 'ac', stop: -1, maxStep: 'x', start: 'cold' })).toBeUndefined();
    expect(parseSimSetup({ stop: 1e9 })).toBeUndefined();
    // A project without simulation data writes no simulation fields.
    expect(JSON.parse(serializeProject(emptyDoc(), DEFAULT_SETTINGS, null))).not.toHaveProperty('simSetup');
  });
});
