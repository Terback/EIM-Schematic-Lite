// What the waveform viewer plots (V2). Pure, shared by the viewer and every results export
// (Export dialog, standalone waveform PNG / SVG / CSV), so an export shows exactly the traces,
// colours, scales and time window of the viewer.

import type { Probe, SchematicDoc, SymbolDef } from '../../types';
import type { SimResult } from '../analyze';
import { probeTrace, type Trace, type TranRun } from '../transient';
import { probeLabel, PROBE_COLORS } from '../probes';
import { autoY, type YScale } from './plot';
import { scopeProbes } from './scopeProbes';

export interface WaveRow {
  p: Probe;
  name: string;
  color: string;
  trace: Trace | null;
}

/**
 * The viewer's time window and vertical scales (session state, published by the viewer so exports
 * match it). t0 / t1 in seconds; vdiv / adiv = fixed units per division (null = automatic);
 * scopeHidden = Zoolark channel rows switched off in the viewer.
 */
export interface PlotView {
  t0: number;
  t1: number;
  vdiv: number | null;
  adiv: number | null;
  scopeHidden: string[];
}

/** Document probes, then Zoolark oscilloscope channels (session-only rows). */
export function waveRows(doc: SchematicDoc, getSym: (id: string) => SymbolDef, run: TranRun | null, res: SimResult | null, scopeHidden: ReadonlySet<string> | readonly string[]): WaveRow[] {
  const hidden = new Set(scopeHidden);
  return [
    ...(doc.probes ?? []).map((p) => ({ p, name: probeLabel(p, doc, getSym), color: p.color ?? PROBE_COLORS[0], trace: run ? probeTrace(run, p) : null })),
    ...scopeProbes(doc, getSym, res).map((s) => ({ ...s, p: hidden.has(s.p.id) ? { ...s.p, hidden: true } : s.p, trace: run ? probeTrace(run, s.p) : null })),
  ];
}

/** Rows drawn in the plot: simulated and not hidden. */
export const shownRows = (rows: WaveRow[]) => rows.filter((r) => r.trace && !r.p.hidden);

/** Vertical scale for one unit over the shown rows (automatic unless `fixed`), null if none uses it. */
export function yScaleFor(shown: WaveRow[], unit: 'V' | 'A', fixed: number | null): YScale | null {
  const list = shown.filter((r) => r.trace?.unit === unit);
  if (!list.length) return null;
  let mn = Infinity;
  let mx = -Infinity;
  for (const r of list) {
    const y = r.trace!.y;
    for (let k = 0; k < y.length; k++) {
      const v = y[k];
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
  }
  return autoY(mn, mx, fixed ?? undefined);
}

/** CSV field: quoted when it contains a comma, quote or line break. */
const csvField = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/**
 * CSV of the simulated waveforms: one row per simulated time point of the whole run, time in
 * seconds, then one column per row given (header "name (V)" / "name (A)"). Values are the
 * simulator's numbers unchanged (shortest exact decimal); an empty field where there is no value.
 */
export function waveformCsv(t: Float64Array, rows: WaveRow[]): string {
  const cols = rows.filter((r) => r.trace);
  const out: string[] = [['time (s)', ...cols.map((r) => `${r.name} (${r.trace!.unit})`)].map(csvField).join(',')];
  for (let k = 0; k < t.length; k++) {
    const line = [String(t[k])];
    for (const r of cols) {
      const v = r.trace!.y[k];
      line.push(Number.isFinite(v) ? String(v) : '');
    }
    out.push(line.join(','));
  }
  return out.join('\r\n') + '\r\n';
}
