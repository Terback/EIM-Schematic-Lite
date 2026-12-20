// Simulation comparison (V2 Milestone 7, design §28). Pure.
//
// After the connection comparison has paired the two views, the corresponding NODES (a schematic
// connection and the breadboard terminals that stand for it) and BRANCHES (two-terminal parts in
// both views) are simulated and compared: DC voltages and currents, or for a transient run the
// minimum, maximum, average and frequency of each waveform. Voltages are measured from the
// reference node of each view (GND in the schematic and the terminals that stand for it on the
// breadboard), so the two solvers' own choice of reference does not matter.
//
// Outcomes are kept apart: a part without a model (unsupported), a simulation that could not be
// solved (failed), and a real difference between the circuits (mismatch).

import type { Probe, SchematicDoc, SimSetup } from '../../types';
import type { GetSym } from '../../editor/tools/docOps';
import type { Diagnostic, Netlist, TerminalRef } from '../netlist/types';
import { terminalKey } from '../netlist/identity';
import { simulateDc, type SimResult } from '../analyze';
import { measure, probeTrace, simulateTran, type TranRun } from '../transient';
import { formatSi } from '../models/values';
import type { Comparison } from './compare';

export type SimStatus = 'match' | 'mismatch' | 'unsupported' | 'failed' | 'nothing';
export type SimMeasure = 'dc' | 'min' | 'max' | 'avg' | 'frequency';

export interface SimRow {
  label: string;
  kind: 'voltage' | 'current';
  measure: SimMeasure;
  unit: 'V' | 'A' | 'Hz';
  /** Schematic and breadboard values (NaN = no value). */
  a: number;
  b: number;
  tol: number;
  ok: boolean;
  /** What to show on the canvas. */
  at: { a: TerminalRef | string; b: TerminalRef | string };
}

export interface SimProblem {
  view: 'schematic' | 'breadboard';
  message: string;
}

export interface SimComparison {
  status: SimStatus;
  analysis: 'dc' | 'tran';
  rows: SimRow[];
  /** Why there is no comparison (unsupported / failed), per view. */
  problems: SimProblem[];
  /** Plain-language summary. */
  summary: string;
}

/** DC: within 1 mV / 1 µA + 0.5 % of the larger value. */
export const DC_TOL = { V: 1e-3, A: 1e-6, rel: 0.005 };
/** Transient: within 1 mV / 1 µA + 0.5 % of the schematic signal's span; frequency within 1 %. */
export const TRAN_TOL = { V: 1e-3, A: 1e-6, rel: 0.005, freq: 0.01 };

const FAIL_CODES = new Set(['sim-no-convergence', 'sim-tran-failed', 'sim-timer-dc', 'sim-source-shorted', 'sim-source-loop', 'sim-isource-open', 'sim-short-circuit']);
/** Reported whatever their severity: the DC operating point of an oscillator is not comparable. */
const ANY_SEVERITY = new Set(['sim-timer-dc']);

/** Problems that stop a meaningful comparison, for the components of one view. */
function problemsOf(diags: Diagnostic[], ids: Set<string>, view: SimProblem['view'], code: (c: string) => boolean): SimProblem[] {
  const out: SimProblem[] = [];
  for (const d of diags) {
    if ((d.severity !== 'error' && !ANY_SEVERITY.has(d.code)) || !code(d.code)) continue;
    const comps = [...(d.at.components ?? []), ...(d.at.terminals ?? []).map((t) => t.component)];
    if (comps.length && !comps.some((c) => ids.has(c))) continue;
    if (!out.some((p) => p.message === d.message)) out.push({ view, message: d.message });
  }
  return out;
}

export interface SimSide {
  ids: Set<string>;
  nl: Netlist;
}

function verdict(cmp: Comparison, analysis: 'dc' | 'tran', rows: SimRow[], problems: SimProblem[], unsupported: boolean): SimComparison {
  if (problems.length) {
    const status: SimStatus = unsupported ? 'unsupported' : 'failed';
    const summary = unsupported
      ? 'Not compared: a part has no simulation model. This says nothing about your wiring.'
      : 'Not compared: a circuit could not be simulated. ' + (cmp.ok ? 'Check the messages below.' : 'This usually follows from the wiring differences above.');
    return { status, analysis, rows: [], problems, summary };
  }
  if (!rows.length) return { status: 'nothing', analysis, rows, problems, summary: 'Nothing to compare: no connection exists in both views.' };
  const bad = rows.filter((r) => !r.ok).length;
  if (!bad) return { status: 'match', analysis, rows, problems, summary: `Both circuits give the same ${analysis === 'dc' ? 'voltages and currents' : 'waveforms'} (${rows.length} values within tolerance).` };
  return {
    status: 'mismatch',
    analysis,
    rows,
    problems,
    summary:
      `${bad} of ${rows.length} values differ.` +
      (!cmp.ok
        ? ' The wiring differs (see above), so different readings are expected until it is fixed.'
        : cmp.findings.some((f) => f.kind === 'switch-position')
          ? ' A switch is set differently (see above), so different readings are expected.'
          : ''),
  };
}

const netOf = (nl: Netlist, t: TerminalRef) => nl.netOfTerminal.get(terminalKey(t));

/** DC operating points of both views, compared. `a` / `b` may be the same result (one document). */
export function compareDc(cmp: Comparison, sa: SimSide & { res: SimResult }, sb: SimSide & { res: SimResult }): SimComparison {
  const unsupported = [...problemsOf(sa.res.diagnostics, sa.ids, 'schematic', (c) => c === 'sim-unsupported'), ...problemsOf(sb.res.diagnostics, sb.ids, 'breadboard', (c) => c === 'sim-unsupported')];
  if (unsupported.length) return verdict(cmp, 'dc', [], unsupported, true);
  const failed = [...problemsOf(sa.res.diagnostics, sa.ids, 'schematic', (c) => FAIL_CODES.has(c)), ...problemsOf(sb.res.diagnostics, sb.ids, 'breadboard', (c) => FAIL_CODES.has(c))];
  if (!sa.res.ok && !failed.some((p) => p.view === 'schematic')) failed.push({ view: 'schematic', message: 'The schematic could not be simulated.' });
  if (!sb.res.ok && !failed.some((p) => p.view === 'breadboard')) failed.push({ view: 'breadboard', message: 'The breadboard circuit could not be simulated.' });
  if (failed.length) return verdict(cmp, 'dc', [], failed, false);

  const rows: SimRow[] = [];
  const g = cmp.nodes.find((n) => n.ground);
  const v = (s: SimSide & { res: SimResult }, t: TerminalRef, ref: TerminalRef | undefined) => {
    const n = netOf(s.nl, t);
    const r = ref && netOf(s.nl, ref);
    if (n === undefined || s.res.netState[n] !== 'ok') return NaN;
    if (r === undefined || r === null) return s.res.netV[n];
    return s.res.netState[r] === 'ok' ? s.res.netV[n] - s.res.netV[r] : NaN;
  };
  for (const node of cmp.nodes) {
    if (node.ground) continue;
    const a = v(sa, node.a, g?.a);
    const b = v(sb, node.b, g?.b);
    if (Number.isNaN(a) && Number.isNaN(b)) continue;
    const tol = DC_TOL.V + DC_TOL.rel * Math.max(Math.abs(a), Math.abs(b));
    rows.push({ label: node.label, kind: 'voltage', measure: 'dc', unit: 'V', a, b, tol, ok: Math.abs(a - b) <= tol, at: { a: node.a, b: node.b } });
  }
  for (const br of cmp.branches) {
    const ia = sa.res.parts.get(br.a)?.i;
    const ib0 = sb.res.parts.get(br.b)?.i;
    if (ia === undefined && ib0 === undefined) continue;
    const a = ia ?? NaN;
    const b = ib0 === undefined ? NaN : br.flip ? -ib0 : ib0;
    const tol = DC_TOL.A + DC_TOL.rel * Math.max(Math.abs(a), Math.abs(b));
    rows.push({ label: `I(${br.label})`, kind: 'current', measure: 'dc', unit: 'A', a, b, tol, ok: Math.abs(a - b) <= tol, at: { a: br.a, b: br.b } });
  }
  return verdict(cmp, 'dc', rows, [], false);
}

/** Transient runs of both views, compared by min / max / average / frequency of each waveform. */
export function compareTran(cmp: Comparison, sa: SimSide & { run: TranRun }, sb: SimSide & { run: TranRun }): SimComparison {
  const unsupported = [...problemsOf(sa.run.compiled.diagnostics, sa.ids, 'schematic', (c) => c === 'sim-unsupported'), ...problemsOf(sb.run.compiled.diagnostics, sb.ids, 'breadboard', (c) => c === 'sim-unsupported')];
  if (unsupported.length) return verdict(cmp, 'tran', [], unsupported, true);
  const failed = [...problemsOf(sa.run.diagnostics, sa.ids, 'schematic', (c) => FAIL_CODES.has(c)), ...problemsOf(sb.run.diagnostics, sb.ids, 'breadboard', (c) => FAIL_CODES.has(c))];
  if (!sa.run.ok && !failed.some((p) => p.view === 'schematic')) failed.push({ view: 'schematic', message: sa.run.tran?.error ?? 'The schematic could not be simulated.' });
  if (!sb.run.ok && !failed.some((p) => p.view === 'breadboard')) failed.push({ view: 'breadboard', message: sb.run.tran?.error ?? 'The breadboard circuit could not be simulated.' });
  if (failed.length) return verdict(cmp, 'tran', [], failed, false);

  const rows: SimRow[] = [];
  const g = cmp.nodes.find((n) => n.ground);
  // min / max / average over the whole run; frequency over its second half, after the start-up
  // (a 555 has a longer first cycle).
  const stats = (run: TranRun, p: Probe) => {
    const tr = probeTrace(run, p);
    if (!tr || !run.tran) return null;
    const t = run.tran.t;
    const end = t[t.length - 1] ?? 0;
    const late = measure(t, tr.y, end / 2, end);
    return { ...measure(t, tr.y), frequency: late.frequency, latePp: late.pp };
  };
  const push = (label: string, kind: SimRow['kind'], unit: 'V' | 'A', a: ReturnType<typeof stats>, b: ReturnType<typeof stats>, at: SimRow['at'], flip = false) => {
    if (!a && !b) return;
    const nan = { min: NaN, max: NaN, avg: NaN, pp: NaN, frequency: NaN, rms: NaN, latePp: NaN };
    const ma = a ?? nan;
    let mb = b ?? nan;
    if (flip) mb = { ...mb, min: -mb.max, max: -mb.min, avg: -mb.avg };
    const span = Math.max(Number.isFinite(ma.pp) ? ma.pp : 0, Math.abs(ma.max) || 0, Math.abs(ma.min) || 0);
    const tol = (unit === 'V' ? TRAN_TOL.V : TRAN_TOL.A) + TRAN_TOL.rel * span;
    for (const m of ['min', 'max', 'avg'] as const) rows.push({ label, kind, measure: m, unit, a: ma[m], b: mb[m], tol, ok: Math.abs(ma[m] - mb[m]) <= tol, at });
    // Frequency only for signals that really swing in both views (a microvolt ripple has none
    // worth comparing; a flat signal against a swinging one already differs in min / max).
    if ((Number.isFinite(ma.frequency) || Number.isFinite(mb.frequency)) && ma.latePp > tol && mb.latePp > tol) {
      const ftol = TRAN_TOL.freq * Math.max(Math.abs(ma.frequency) || 0, Math.abs(mb.frequency) || 0);
      rows.push({ label, kind, measure: 'frequency', unit: 'Hz', a: ma.frequency, b: mb.frequency, tol: ftol, ok: Math.abs(ma.frequency - mb.frequency) <= ftol, at });
    }
  };
  for (const node of cmp.nodes) {
    if (node.ground) continue;
    const pa: Probe = { id: 'cmp-a', kind: 'voltage', component: node.a.component, pin: node.a.pin, ...(g ? { ref: g.a } : {}) };
    const pb: Probe = { id: 'cmp-b', kind: 'voltage', component: node.b.component, pin: node.b.pin, ...(g ? { ref: g.b } : {}) };
    push(node.label, 'voltage', 'V', stats(sa.run, pa), stats(sb.run, pb), { a: node.a, b: node.b });
  }
  for (const br of cmp.branches) {
    push(`I(${br.label})`, 'current', 'A', stats(sa.run, { id: 'cmp-a', kind: 'current', component: br.a }), stats(sb.run, { id: 'cmp-b', kind: 'current', component: br.b }), { a: br.a, b: br.b }, br.flip);
  }
  return verdict(cmp, 'tran', rows, [], false);
}

/** A value as shown in the panel. */
export const simValue = (v: number, unit: SimRow['unit']) => (Number.isFinite(v) ? formatSi(v, unit) : '—');

/** Which analysis to compare: the reference document's own setting. */
export const analysisOf = (doc: SchematicDoc): 'dc' | 'tran' => (doc.simSetup?.analysis === 'tran' ? 'tran' : 'dc');

/** The breadboard document simulated with the reference's transient settings (a copy; never saved). */
export const withSetup = (doc: SchematicDoc, setup: SimSetup | undefined): SchematicDoc => (doc.simSetup === setup ? doc : { ...doc, simSetup: setup });

/** Simulate and compare synchronously (tests; the editor runs transients in workers). */
export function simulateAndCompare(
  cmp: Comparison,
  a: { doc: SchematicDoc; getSym: GetSym; nl: Netlist; ids: Set<string> },
  b: { doc: SchematicDoc; getSym: GetSym; nl: Netlist; ids: Set<string> },
  analysis: 'dc' | 'tran' = analysisOf(a.doc),
): SimComparison {
  const same = a.doc === b.doc;
  if (analysis === 'dc') {
    const ra = simulateDc(a.doc, a.getSym, {}, { nl: a.nl });
    const rb = same ? ra : simulateDc(b.doc, b.getSym, {}, { nl: b.nl });
    return compareDc(cmp, { ...a, res: ra }, { ...b, res: rb });
  }
  const ra = simulateTran(a.doc, a.getSym, {}, { nl: a.nl });
  const rb = same ? ra : simulateTran(withSetup(b.doc, a.doc.simSetup), b.getSym, {}, { nl: b.nl });
  return compareTran(cmp, { ...a, run: ra }, { ...b, run: rb });
}
