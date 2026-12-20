// V2: Simulation Results Export (Export dialog options, presets, standalone waveforms, CSV).
// Every value in an export must be the simulator's: the tests compare the SVG / CSV content with
// the same results computed directly.
import '../persistence/serialize';
import { describe, expect, it } from 'vitest';
import { parseProject } from '../persistence/serialize';
import type { SchematicDoc, SymbolDef } from '../types';
import { resolveSymbol } from '../library/registry';
import { THEMES } from '../editor/renderer/themes';
import { buildExportSvg, REGION_CLIP_ID, type ExportOptions } from '../export/exporters';
import { simulateDc } from './analyze';
import { measure, probeTrace, simulateTran, snapshotAt, type TranRun } from './transient';
import { probeReading } from './probes';
import { formatSi } from './models/values';
import { instPanelText } from './instrumentReadings';
import { anyResults, buildResultsSvg, buildWaveformSvg, CLEAN_RESULTS, presetOf, PRESETS, resultsStatus, type ResultsInput, type ResultsOptions } from './export/results';
import { waveformCsv, waveRows } from './ui/waveData';

const fs: { readFileSync(p: string, enc: 'utf8'): string } = await import('node:' + 'fs');

let docSymbols: Record<string, SymbolDef> = {};
const getSym = (sid: string) => docSymbols[sid] ?? resolveSymbol(sid);
const load = (file: string): SchematicDoc => {
  const doc = parseProject(fs.readFileSync(`examples/v2/${file}.schematic.json`, 'utf8')).doc;
  docSymbols = doc.symbols;
  return doc;
};
const opts = (region: ExportOptions['region'] = null): ExportOptions => ({ theme: THEMES.monochrome, getSym, background: 'white', padding: 20, includeRefImage: false, refImage: null, region });
const ALL: ResultsOptions = { ...PRESETS.report, layout: 'below' };

function dcInput(doc: SchematicDoc, status: ResultsInput['status'] = 'ok'): ResultsInput {
  const result = simulateDc(doc, getSym);
  return { status, analysis: 'dc', result, tran: null, pressed: new Set(), off: new Set(), cursorA: null, cursorB: null, view: null };
}
function tranInput(doc: SchematicDoc, cursors: [number | null, number | null] = [null, null]): ResultsInput & { tran: TranRun } {
  const run = simulateTran(doc, getSym);
  const tr = run.tran!;
  const result = { ...snapshotAt(run, tr.points - 1), nl: run.nl, compiled: run.compiled };
  return { status: 'ok', analysis: 'tran', result, tran: run, pressed: new Set(), off: new Set(), cursorA: cursors[0], cursorB: cursors[1], view: null };
}
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe('presets and the default', () => {
  it('Clean Diagram is the default and equals the V1 export byte for byte', () => {
    expect(anyResults(CLEAN_RESULTS)).toBe(false);
    expect(presetOf(CLEAN_RESULTS)).toBe('clean');
    for (const file of ['01-voltage-divider', '09-rc-charging', '23-555-astable', '35-555-astable-breadboard', '33-zoolark-low-pass-breadboard']) {
      const doc = load(file);
      const ri = dcInput(doc);
      expect(buildResultsSvg(doc, opts(), ri, CLEAN_RESULTS)!.svg).toBe(buildExportSvg(doc, opts())!.svg);
      const region = { x: 100, y: 100, w: 300, h: 200 };
      expect(buildResultsSvg(doc, opts(region), ri, CLEAN_RESULTS)!.svg).toBe(buildExportSvg(doc, opts(region))!.svg);
    }
  });

  it('presets select the documented options', () => {
    expect(PRESETS.annotated).toEqual({ probes: true, instruments: true, states: true, waveforms: false, table: false, summary: false });
    expect(PRESETS.waveform).toEqual({ probes: false, instruments: false, states: false, waveforms: true, table: true, summary: false });
    expect(Object.values(PRESETS.report).every(Boolean)).toBe(true);
    expect(presetOf({ ...CLEAN_RESULTS, probes: true })).toBeNull();
  });

  it('never changes the document', () => {
    const doc = load('09-rc-charging');
    const before = JSON.stringify(doc);
    buildResultsSvg(doc, opts(), tranInput(doc, [1e-3, 2e-3]), ALL);
    expect(JSON.stringify(doc)).toBe(before);
  });
});

describe('DC circuits', () => {
  it('probe readings are the simulated values', () => {
    const doc = load('01-voltage-divider');
    const ri = dcInput(doc);
    const svg = buildResultsSvg(doc, opts(), ri, { ...CLEAN_RESULTS, probes: true })!.svg;
    const probes = doc.probes ?? [];
    expect(probes.length).toBeGreaterThan(0);
    for (const p of probes) {
      const r = probeReading(p, ri.result!.nl, ri.result!);
      expect(r.ok).toBe(true);
      expect(svg).toContain(`data-probe="${p.id}" data-value="${r.text}"`);
    }
    // Only what was asked for.
    expect(svg).not.toContain('data-sim="waveforms"');
    expect(svg).not.toContain('data-sim="summary"');
    expect(svg).not.toContain('data-sim="status"');
  });

  it('component states: LED glow from the simulated current, switch artwork from the document', () => {
    const doc = load('30-led-switch-schematic');
    const ri = dcInput(doc);
    const lit = [...ri.result!.parts.values()].filter((r) => (r.brightness ?? 0) > 0.002);
    const svg = buildResultsSvg(doc, opts(), ri, { ...CLEAN_RESULTS, states: true })!.svg;
    expect(count(svg, /data-sim="led-glow"/g)).toBe(lit.length);
    expect(buildResultsSvg(doc, opts(), ri, { ...CLEAN_RESULTS, probes: true })!.svg).not.toContain('led-glow');
  });

  it('instrument readings: VEGO / MEGO displays and the readings table use the simulated values', () => {
    const doc = load('25-mego-vego-ohms-law');
    const ri = dcInput(doc);
    const insts = doc.components.filter((c) => ri.result!.parts.get(c.id)?.inst);
    expect(insts.length).toBeGreaterThan(1);
    const svg = buildResultsSvg(doc, opts(), ri, { ...CLEAN_RESULTS, instruments: true, table: true })!.svg;
    for (const c of insts) expect(svg).toContain(instPanelText(ri.result!.parts.get(c.id)!.inst).replace(/&/g, '&amp;'));
    expect(svg).toContain('Instrument readings');
  });

  it('a DC result asked for waveforms says they need a transient analysis', () => {
    const doc = load('01-voltage-divider');
    const svg = buildResultsSvg(doc, opts(), dcInput(doc), { ...CLEAN_RESULTS, waveforms: true })!.svg;
    expect(svg).toContain('Waveforms need a transient analysis');
    expect(svg).not.toContain('data-sim="trace"');
  });
});

describe('transient circuits', () => {
  it('RC charging: waveform plot, legend, cursors, axes with units and the measurement table', () => {
    const doc = load('09-rc-charging');
    const ri = tranInput(doc, [1e-3, 3e-3]);
    const tr = ri.tran.tran!;
    const svg = buildResultsSvg(doc, opts(), ri, { ...PRESETS.waveform, layout: 'below' })!.svg;
    const rows = waveRows(doc, getSym, ri.tran, ri.result, []).filter((r) => r.trace && !r.p.hidden);
    expect(rows.length).toBeGreaterThan(0);
    expect(count(svg, /data-sim="trace"/g)).toBe(rows.length);
    expect(count(svg, /data-sim="legend"/g)).toBe(rows.length);
    for (const r of rows) expect(svg).toContain(`stroke="${r.color}"`);
    expect(svg).toContain('data-cursor="A"');
    expect(svg).toContain('stroke-dasharray="4 3"'); // cursor B
    expect(svg).toContain('Time (s)');
    expect(svg).toContain('Voltage (V)');
    // Table: the viewer's measurements between the cursors.
    for (const r of rows) {
      const m = measure(tr.t, r.trace!.y, 1e-3, 3e-3);
      expect(svg).toContain(formatSi(m.pp, r.trace!.unit, 4));
      expect(svg).toContain(formatSi(m.max, r.trace!.unit, 4));
    }
    expect(svg).toContain('Measured over A–B');
  });

  it('follows the viewer: time window, fixed scales and hidden traces', () => {
    const doc = load('09-rc-charging');
    const ri = tranInput(doc);
    const full = buildResultsSvg(doc, opts(), ri, { ...CLEAN_RESULTS, waveforms: true })!.svg;
    const zoom = buildResultsSvg(doc, opts(), { ...ri, view: { t0: 1e-3, t1: 2e-3, vdiv: 2, adiv: null, scopeHidden: [] } }, { ...CLEAN_RESULTS, waveforms: true })!.svg;
    expect(full).not.toBe(zoom);
    expect(zoom).toContain('Time/div 100 µs');
    expect(zoom).toContain('V/div 2 V');
    const hidden = { ...doc, probes: (doc.probes ?? []).map((p, i) => (i === 0 ? { ...p, hidden: true } : p)) };
    const h = buildResultsSvg(hidden, opts(), tranInput(hidden), { ...CLEAN_RESULTS, waveforms: true })!.svg;
    expect(count(h, /data-sim="trace"/g)).toBe(count(full, /data-sim="trace"/g) - 1);
  });

  it('NE555 astable: the measured frequency is the simulated one', () => {
    const doc = load('23-555-astable');
    const ri = tranInput(doc);
    const tr = ri.tran.tran!;
    expect(tr.ok).toBe(true);
    const end = tr.t[tr.points - 1];
    const view = { t0: end / 2, t1: end, vdiv: null, adiv: null, scopeHidden: [] };
    const svg = buildResultsSvg(doc, opts(), { ...ri, view }, { ...PRESETS.report, layout: 'beside' })!.svg;
    const freqs = (doc.probes ?? []).map((p) => measure(tr.t, probeTrace(ri.tran, p)!.y, end / 2, end).frequency).filter(Number.isFinite);
    expect(freqs.length).toBeGreaterThan(0);
    for (const fq of freqs) expect(svg).toContain(formatSi(fq, 'Hz', 4));
    expect(svg).toContain('Simulation summary');
    expect(svg).toContain('Transient');
  });

  it('breadboard (LOTG) builds export like their schematic versions', () => {
    for (const file of ['32-rc-charging-breadboard', '35-555-astable-breadboard', '33-zoolark-low-pass-breadboard']) {
      const doc = load(file);
      const ri = tranInput(doc);
      const res = buildResultsSvg(doc, opts(), ri, ALL)!;
      expect(res.width).toBeGreaterThan(0);
      expect(count(res.svg, /data-sim="trace"/g)).toBeGreaterThan(0);
      expect(count(res.svg, /data-sim="probe"/g)).toBe((doc.probes ?? []).length);
    }
  });

  it('Zoolark: simulated scope screen with instrument readings; never the illustrative waveform otherwise', () => {
    const doc = load('33-zoolark-low-pass-breadboard');
    const ri = tranInput(doc);
    const withInst = buildResultsSvg(doc, opts(), ri, { ...CLEAN_RESULTS, instruments: true })!.svg;
    expect(withInst).toMatch(/data-zoolark-scope="(tran|dc)"/);
    expect(withInst).not.toContain('data-zoolark-scope="none"');
    const without = buildResultsSvg(doc, opts(), ri, { ...CLEAN_RESULTS, probes: true })!.svg;
    expect(without).toContain('data-zoolark-scope="none"');
    expect(without).toContain('readings not exported');
  });
});

describe('framing and layout', () => {
  it('region export keeps its exact clip; panels go below or beside', () => {
    const doc = load('09-rc-charging');
    const ri = tranInput(doc);
    const region = { x: 0, y: 0, w: 400, h: 300 };
    const below = buildResultsSvg(doc, opts(region), ri, { ...PRESETS.report, layout: 'below' })!;
    const beside = buildResultsSvg(doc, opts(region), ri, { ...PRESETS.report, layout: 'beside' })!;
    for (const r of [below, beside]) {
      expect(r.svg).toContain(`<clipPath id="${REGION_CLIP_ID}" clipPathUnits="userSpaceOnUse"><rect x="0" y="0" width="400" height="300"/>`);
      expect(r.svg).toContain('selected region');
    }
    expect(beside.width).toBeGreaterThan(below.width);
    expect(below.height).toBeGreaterThan(beside.height);
  });
});

describe('result status', () => {
  it('failed, incomplete and outdated results are labelled', () => {
    const doc = load('01-voltage-divider');
    const ri = dcInput(doc);
    for (const [status, text] of [
      ['outdated', 'OUTDATED'],
      ['running', 'INCOMPLETE'],
      ['failed', 'FAILED'],
    ] as const) {
      const svg = buildResultsSvg(doc, opts(), { ...ri, status }, { ...CLEAN_RESULTS, probes: true, summary: true })!.svg;
      expect(svg).toContain(text);
      expect(svg).toContain('data-sim="status"');
    }
    const none = buildResultsSvg(doc, opts(), { ...ri, status: 'none', result: null }, ALL)!.svg;
    expect(none).toContain('No simulation results');
    expect(none).not.toContain('data-sim="probe"');
    expect(buildResultsSvg(doc, opts(), ri, ALL)!.svg).not.toContain('data-sim="status"');
  });

  it('resultsStatus compares the results with the current document', () => {
    const doc = load('01-voltage-divider');
    const result = simulateDc(doc, getSym);
    const base = { running: true, result, tran: null, progress: null, analysis: 'dc' as const, docOf: doc };
    expect(resultsStatus(base, doc)).toBe('ok');
    expect(resultsStatus({ ...base, docOf: { ...doc } }, doc)).toBe('outdated');
    expect(resultsStatus({ ...base, running: false }, doc)).toBe('none');
    expect(resultsStatus({ ...base, result: { ...result, ok: false } }, doc)).toBe('failed');
    expect(resultsStatus({ ...base, analysis: 'tran', progress: 0.4 }, doc)).toBe('running');
  });
});

describe('standalone waveform export', () => {
  it('SVG plot and CSV with the exact simulated values', () => {
    const doc = load('11-rc-low-pass');
    const ri = tranInput(doc);
    const tr = ri.tran.tran!;
    const img = buildWaveformSvg(doc, getSym, ri)!;
    expect(img.svg).toContain('Waveforms');
    expect(img.svg).toContain('data-sim="trace"');
    const rows = waveRows(doc, getSym, ri.tran, ri.result, []).filter((r) => r.trace && !r.p.hidden);
    const csv = waveformCsv(tr.t, rows);
    const lines = csv.trimEnd().split('\r\n');
    expect(lines.length).toBe(tr.points + 1);
    expect(lines[0]).toBe(['time (s)', ...rows.map((r) => `${r.name} (${r.trace!.unit})`)].map((s) => (/[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)).join(','));
    for (const k of [0, 1, Math.floor(tr.points / 2), tr.points - 1]) {
      const cells = lines[k + 1].split(',').map(Number);
      expect(cells[0]).toBe(tr.t[k]);
      rows.forEach((r, i) => expect(cells[i + 1]).toBe(r.trace!.y[k]));
    }
  });

  it('CSV quotes names with commas and quotes', () => {
    const t = Float64Array.from([0, 1e-3]);
    const csv = waveformCsv(t, [{ p: { id: 'p', kind: 'voltage', component: 'c', pin: '1' }, name: 'V(a, "b")', color: '#000', trace: { id: 'p', kind: 'voltage', unit: 'V', y: Float64Array.from([1, NaN]) } }]);
    expect(csv).toBe('time (s),"V(a, ""b"") (V)"\r\n0,1\r\n0.001,\r\n');
  });
});

describe('Simulation Playback snapshot export (static, no animation)', () => {
  it('labels the playback instant as instantaneous and rating warnings as whole-run, marks the plot', async () => {
    const { playbackSnapshot } = await import('./transient');
    const doc = load('23-555-astable');
    const ri = tranInput(doc);
    const t = 1.2;
    const result = { ...playbackSnapshot(ri.tran, t, 0.01), nl: ri.tran.nl, compiled: ri.tran.compiled, playT: t };
    const svg = buildResultsSvg(doc, opts(), { ...ri, result }, ALL)!.svg;
    expect(svg).toContain('at playback time 1.2 s (instantaneous');
    expect(svg).toContain('worst case over the whole run');
    expect(svg).toContain('data-sim="playhead" data-t="1.2"');
    // Without playback: unchanged labels, no playhead.
    const plain = buildResultsSvg(doc, opts(), ri, ALL)!.svg;
    expect(plain).not.toContain('playback');
    expect(plain).not.toContain('data-sim="playhead"');
    expect(plain).toContain('at the end of the run');
  });
});
