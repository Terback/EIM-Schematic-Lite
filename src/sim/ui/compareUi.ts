// Editor side of the schematic ↔ breadboard comparison (V2 Milestone 7). Session state only: the
// panel, the reference file, regions, confirmed pairings, simulation results and the focused item
// are never part of the document, its history, autosave or exports. Comparing never changes the
// document.

import { useMemo } from 'react';
import { create } from 'zustand';
import { useEditor } from '../../store/editorStore';
import type { Rect, SchematicDoc, SymbolDef } from '../../types';
import type { GetSym } from '../../editor/tools/docOps';
import { componentBodyRect, inflate, unionRect } from '../../editor/geometry/bounds';
import { fitRect } from '../../editor/geometry/view';
import { resolveSymbol } from '../../library/registry';
import { parseProject } from '../../persistence/serialize';
import { loadUntitledCopy, pickFile } from '../../persistence/projectFiles';
import { extractNetlist, type Netlist, type TerminalRef } from '../netlist';
import { compileDc } from '../models/compile';
import { warmStart } from '../analyze';
import { finishTran, MAX_POINTS, tranSettings, type TranRun } from '../transient';
import { tranAsync, type TranJob } from '../worker/client';
import { compareDocument, compareWithReference, type Comparison, type Finding } from '../verify/compare';
import { analysisOf, compareDc, compareTran, withSetup, type SimComparison, type SimRow } from '../verify/simCompare';
import { simulateDc } from '../analyze';
import { EXPERIMENTS, templateText, type ExperimentTemplate } from '../verify/experiments';
import { netlistOf } from './netUi';

export interface CompareReference {
  /** Shown in the panel: the file name or the template title. */
  title: string;
  doc: SchematicDoc;
  /** Set when the reference is a read-only experiment template. */
  template?: string;
}

export interface SideData {
  doc: SchematicDoc;
  getSym: GetSym;
  nl: Netlist;
  ids: Set<string>;
}

export interface CompareResult extends Comparison {
  /** Which view(s) of the comparison are in the current document. */
  current: 'both' | 'schematic' | 'breadboard';
  /** With a reference file: the side it is on (a = schematic, b = build). */
  referenceSide?: 'a' | 'b';
  /** The two compared sides (for the simulation comparison). */
  sides: { a: SideData; b: SideData };
  /**
   * This drawing alone, without a reference file or regions, lacks one side (or both): nothing is
   * compared, and no part is reported as "only in one view" (that would be misleading).
   */
  absent?: 'schematic' | 'build' | 'both';
}

export interface Regions {
  reference?: string[];
  target?: string[];
}

export type Focus = { kind: 'finding'; i: number } | { kind: 'sim'; i: number };

interface SimState {
  state: 'idle' | 'running' | 'done';
  result?: SimComparison;
  /** The document the result belongs to (a newer document makes it outdated). */
  doc?: SchematicDoc;
  analysis: 'auto' | 'dc' | 'tran';
}

interface CompareUi {
  open: boolean;
  reference: CompareReference | null;
  focused: Focus | null;
  regions: Regions;
  /** Pairings the user confirmed: [schematic id, breadboard id]. */
  pairs: [string, string][];
  sim: SimState;
  setOpen(open: boolean): void;
  setReference(r: CompareReference | null): void;
  setFocused(f: Focus | null): void;
  setRegions(r: Regions): void;
  confirmPair(a: string, b: string): void;
  clearPairs(): void;
  setSim(s: Partial<SimState>): void;
}

let job: TranJob | null = null;
const stopJob = () => {
  job?.cancel();
  job = null;
};

const NO_SIM: SimState = { state: 'idle', analysis: 'auto' };

export const useCompare = create<CompareUi>((set, get) => ({
  open: false,
  reference: null,
  focused: null,
  regions: {},
  pairs: [],
  sim: NO_SIM,
  setOpen: (open) => {
    if (!open) stopJob();
    set({ open, focused: null, ...(open ? {} : { sim: { ...NO_SIM, analysis: get().sim.analysis } }) });
  },
  setReference: (reference) => {
    stopJob();
    set({ reference, focused: null, pairs: [], regions: {}, sim: { ...NO_SIM, analysis: get().sim.analysis } });
  },
  setFocused: (focused) => set({ focused }),
  setRegions: (regions) => set({ regions, focused: null, pairs: [] }),
  confirmPair: (a, b) => set({ pairs: [...get().pairs.filter(([x, y]) => x !== a && y !== b), [a, b]], focused: null }),
  clearPairs: () => set({ pairs: [], focused: null }),
  setSim: (s) => set({ sim: { ...get().sim, ...s } }),
}));

// A reference belongs to the drawing it was chosen for: loading another document (open, new,
// import, restore) drops it, with the regions and pairings. Only loadDocument empties both history
// stacks while changing the document; startExperiment sets its template reference right after.
useEditor.subscribe((s, prev) => {
  if (s.doc !== prev.doc && s.past !== prev.past && s.past.length === 0 && s.future.length === 0) {
    const c = useCompare.getState();
    if (c.reference || c.regions.reference || c.regions.target || c.pairs.length || c.sim.result) c.setReference(null);
  }
});

/** Largest project file accepted as a reference. */
const MAX_REFERENCE_BYTES = 20 * 1024 * 1024;

let last: { key: unknown[]; r: CompareResult } | null = null;

/** The comparison for these inputs (cached: the panel and the canvas overlay share it). */
export function compareNow(doc: SchematicDoc, getSym: (id: string) => SymbolDef, official: unknown, custom: unknown, reference: CompareReference | null, regions: Regions = {}, pairs: [string, string][] = []): CompareResult {
  const key = [doc, getSym, official, custom, reference, regions, pairs];
  if (last && last.key.every((k, i) => k === key[i])) return last.r;
  const r = compareUncached(doc, getSym, official, custom, reference, regions, pairs);
  last = { key, r };
  return r;
}

function compareUncached(doc: SchematicDoc, getSym: (id: string) => SymbolDef, official: unknown, custom: unknown, reference: CompareReference | null, regions: Regions, pairs: [string, string][]): CompareResult {
  const nl = netlistOf(doc, getSym, official, custom);
  if (!reference) {
    const r = compareDocument(doc, getSym, nl, { ...regions, pairs });
    const sides = { a: { doc, getSym, nl, ids: r.schematicIds }, b: { doc, getSym, nl, ids: r.targetIds } };
    const noA = r.schematicIds.size === 0;
    const noB = r.targetIds.size === 0;
    if (!regions.reference && !regions.target && (noA || noB)) {
      const absent = noA && noB ? 'both' : noA ? 'schematic' : 'build';
      return { ok: false, pairs: [], matched: [], connections: 0, findings: [], nodes: [], branches: [], status: {}, current: 'both', sides, absent };
    }
    return { ...r, current: 'both', sides };
  }
  const s = useEditor.getState();
  const refSym = (id: string) => resolveSymbol(id, reference.doc.symbols, s.officialLibrary, s.customLibrary);
  const ref = { doc: reference.doc, getSym: refSym, nl: extractNetlist(reference.doc, refSym) };
  const r = compareWithReference(ref, { doc, getSym, nl }, { pairs, target: regions.target });
  const here = { doc, getSym, nl, ids: r.targetIds };
  const there = { ...ref, ids: r.referenceIds };
  const sides = r.referenceSide === 'a' ? { a: there, b: here } : { a: here, b: there };
  return { ...r, sides };
}

/** The comparison of the current document while the panel is open (null otherwise). */
export function useComparison(): CompareResult | null {
  const open = useCompare((s) => s.open);
  const reference = useCompare((s) => s.reference);
  const regions = useCompare((s) => s.regions);
  const pairs = useCompare((s) => s.pairs);
  const doc = useEditor((s) => s.doc);
  const getSym = useEditor((s) => s.getSym);
  const official = useEditor((s) => s.officialLibrary);
  const custom = useEditor((s) => s.customLibrary);
  return useMemo(() => (open ? compareNow(doc, getSym, official, custom, reference, regions, pairs) : null), [open, doc, getSym, official, custom, reference, regions, pairs]);
}

export function openCompare() {
  useEditor.getState().setConnectionsOpen(false);
  useCompare.getState().setOpen(true);
}

/** The selected components as the reference or target region (session only). */
export function regionFromSelection(which: keyof Regions) {
  const s = useEditor.getState();
  const ids = s.selection.filter((id) => s.doc.components.some((c) => c.id === id));
  if (!ids.length) {
    s.showToast('Select the parts of the circuit first (drag a box around them), then choose the region.');
    return;
  }
  const c = useCompare.getState();
  const other = which === 'reference' ? 'target' : 'reference';
  const keep = (c.regions[other] ?? []).filter((id) => !ids.includes(id));
  c.setRegions({ [which]: ids, ...(keep.length ? { [other]: keep } : {}) });
}

/** Choose a project file to compare the current drawing against. */
export async function chooseReferenceFile(): Promise<void> {
  const s = useEditor.getState();
  const f = await pickFile('.json,application/json');
  if (!f) return;
  try {
    if (f.size > MAX_REFERENCE_BYTES) throw new Error('the file is too large (max 20 MB).');
    const doc = parseProject(await f.text()).doc;
    useCompare.getState().setReference({ title: f.name, doc });
    openCompare();
  } catch (e) {
    s.showToast(`Could not compare with ${f.name}: ${(e as Error).message}`);
  }
}

/**
 * Start an experiment template: the current drawing is replaced by an untitled copy of the
 * template's schematic (after the usual unsaved-changes question), and the template itself stays
 * the reference of the comparison. `file` picks another file of the template (the solution, or a
 * build with mistakes to find).
 */
export async function startExperiment(t: ExperimentTemplate, file: string, confirmDiscard: () => boolean, name = 'my-build'): Promise<boolean> {
  const s = useEditor.getState();
  if (!confirmDiscard()) return false;
  try {
    const [own, ref] = await Promise.all([templateText(file), templateText(t.schematic)]);
    const doc = parseProject(own).doc;
    loadUntitledCopy(doc, `${t.id}-${name}.schematic.json`);
    useCompare.getState().setReference({ title: t.title, doc: parseProject(ref).doc, template: t.id });
    openCompare();
    s.showToast(`Opened a copy of “${t.title}”. The template itself stays unchanged.`);
    return true;
  } catch (e) {
    s.showToast(`Could not open the template: ${(e as Error).message}`);
    return false;
  }
}

export const experiments = EXPERIMENTS;

// ───────────── Simulation comparison ─────────────

async function tranOf(side: SideData, setup: SchematicDoc['simSetup']): Promise<TranRun | null> {
  const doc = withSetup(side.doc, setup);
  const compiled = compileDc(doc, side.getSym, side.nl, { analysis: 'tran' });
  const settings = tranSettings(doc.simSetup, compiled);
  if (!compiled.active) return finishTran(side.nl, compiled, settings, null);
  const j = tranAsync(compiled.circuit, { ...settings, maxPoints: MAX_POINTS, x0: warmStart(compiled) });
  job = j;
  const tran = await j.done;
  if (job === j) job = null;
  return tran ? finishTran(side.nl, compiled, settings, tran) : null;
}

/** Simulate both views and compare them (DC in this thread, transient in workers). */
export async function runSimCompare(r: CompareResult): Promise<void> {
  const c = useCompare.getState();
  const doc = useEditor.getState().doc;
  stopJob();
  const analysis = c.sim.analysis === 'auto' ? analysisOf(r.sides.a.doc) : c.sim.analysis;
  c.setSim({ state: 'running', result: undefined, doc });
  // Let the panel show "Simulating…" before the solver starts.
  await new Promise((res) => setTimeout(res, 0));
  const { a, b } = r.sides;
  let result: SimComparison;
  try {
    if (analysis === 'dc') {
      const ra = simulateDc(a.doc, a.getSym, {}, { nl: a.nl });
      const rb = a.doc === b.doc ? ra : simulateDc(b.doc, b.getSym, {}, { nl: b.nl });
      result = compareDc(r, { ...a, res: ra }, { ...b, res: rb });
    } else {
      // One document: one run holds both views. Two: the build uses the reference's settings.
      const ra = await tranOf(a, a.doc.simSetup);
      const rb = a.doc === b.doc ? ra : ra && (await tranOf(b, a.doc.simSetup));
      if (!ra || !rb) return; // cancelled
      result = compareTran(r, { ...a, run: ra }, { ...b, run: rb });
    }
  } catch (e) {
    result = { status: 'failed', analysis, rows: [], problems: [{ view: 'schematic', message: (e as Error).message }], summary: 'Not compared: the simulation stopped with an error.' };
  }
  if (useCompare.getState().sim.doc !== doc) return; // superseded
  useCompare.getState().setSim({ state: 'done', result, doc });
}

export function cancelSimCompare() {
  stopJob();
  useCompare.getState().setSim({ state: 'idle', result: undefined });
}

// ───────────── Focus ─────────────

const isCurrent = (r: CompareResult, view: 'a' | 'b') => r.current === 'both' || (view === 'a' ? r.current === 'schematic' : r.current === 'breadboard');

/** Components of a finding that are in the current document. */
export function findingIds(f: Finding, r: CompareResult): string[] {
  return [...new Set([...(isCurrent(r, 'a') ? f.schematic : []), ...(isCurrent(r, 'b') ? f.breadboard : [])])];
}

/** Pins of a finding that are in the current document. */
export function findingPins(f: Finding, r: CompareResult): TerminalRef[] {
  const doc = useEditor.getState().doc;
  const here = new Set(findingIds(f, r));
  return (f.pins ?? []).filter((t) => here.has(t.component) || (r.current === 'both' && doc.components.some((c) => c.id === t.component)));
}

/** Components a simulation row is about, in the current document. */
export function rowIds(row: SimRow, r: CompareResult): string[] {
  const id = (x: TerminalRef | string) => (typeof x === 'string' ? x : x.component);
  return [...new Set([...(isCurrent(r, 'a') ? [id(row.at.a)] : []), ...(isCurrent(r, 'b') ? [id(row.at.b)] : [])])];
}

function frame(ids: string[]) {
  const s = useEditor.getState();
  s.setSelection(ids);
  let rect: Rect | null = null;
  for (const id of ids) {
    const c = s.doc.components.find((x) => x.id === id);
    if (c) rect = unionRect(rect, componentBodyRect(c, s.getSym(c.symbolId)));
  }
  if (!rect) return;
  const box = inflate(rect, 30);
  const { width, height } = s.viewport;
  const fit = fitRect(box, width, height, 60, 2.5);
  // Both views must fit (they can be far apart): zoom out as needed, never in past 100 % / the current zoom.
  const zoom = Math.min(fit.zoom, Math.max(s.view.zoom, 1), 2.5);
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  s.setView({ zoom, offsetX: width / 2 - cx * zoom, offsetY: height / 2 - cy * zoom });
}

/** Select what a finding is about, highlight its strip, pins and wires, and frame it (no document change). */
export function focusFinding(i: number, r: CompareResult) {
  const f = r.findings[i];
  if (!f) return;
  useCompare.getState().setFocused({ kind: 'finding', i });
  const hole = isCurrent(r, 'b') ? f.holes?.[0] : undefined;
  useEditor.getState().setNetHighlight(hole ? { terminal: hole } : null);
  frame(findingIds(f, r));
}

/** Select and frame the parts a simulation row is about. */
export function focusSimRow(i: number, r: CompareResult, rows: SimRow[]) {
  const row = rows[i];
  if (!row) return;
  useCompare.getState().setFocused({ kind: 'sim', i });
  const t = isCurrent(r, 'b') ? row.at.b : row.at.a;
  useEditor.getState().setNetHighlight(typeof t === 'string' ? null : { terminal: t });
  frame(rowIds(row, r));
}
