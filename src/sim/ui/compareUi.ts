// Editor side of the schematic ↔ breadboard comparison (V2 Milestone 7). Session state only: the
// panel, the reference file and the focused finding are never part of the document, its history,
// autosave or exports. Comparing never changes the document.

import { useMemo } from 'react';
import { create } from 'zustand';
import { useEditor } from '../../store/editorStore';
import type { Rect, SchematicDoc, SymbolDef } from '../../types';
import { componentBodyRect, inflate, unionRect } from '../../editor/geometry/bounds';
import { fitRect } from '../../editor/geometry/view';
import { resolveSymbol } from '../../library/registry';
import { parseProject } from '../../persistence/serialize';
import { pickFile } from '../../persistence/projectFiles';
import { extractNetlist } from '../netlist';
import { compareDocument, compareWithReference, type Comparison, type Finding } from '../verify/compare';
import { EXPERIMENTS, templateText, type ExperimentTemplate } from '../verify/experiments';
import { netlistOf } from './netUi';

export interface CompareReference {
  /** Shown in the panel: the file name or the template title. */
  title: string;
  doc: SchematicDoc;
  /** Set when the reference is a read-only experiment template. */
  template?: string;
}

export interface CompareResult extends Comparison {
  /** Which view(s) of the comparison are in the current document. */
  current: 'both' | 'schematic' | 'breadboard';
}

interface CompareUi {
  open: boolean;
  reference: CompareReference | null;
  focused: number | null;
  setOpen(open: boolean): void;
  setReference(r: CompareReference | null): void;
  setFocused(i: number | null): void;
}

export const useCompare = create<CompareUi>((set) => ({
  open: false,
  reference: null,
  focused: null,
  setOpen: (open) => set({ open, focused: null }),
  setReference: (reference) => set({ reference, focused: null }),
  setFocused: (focused) => set({ focused }),
}));

// A reference belongs to the drawing it was chosen for: loading another document (open, new,
// import, restore) drops it. Only loadDocument empties both history stacks while changing the
// document; startExperiment sets its template reference right after its own load.
useEditor.subscribe((s, prev) => {
  if (s.doc !== prev.doc && s.past !== prev.past && s.past.length === 0 && s.future.length === 0 && useCompare.getState().reference) {
    useCompare.getState().setReference(null);
  }
});

/** Largest project file accepted as a reference. */
const MAX_REFERENCE_BYTES = 20 * 1024 * 1024;

export function compareNow(doc: SchematicDoc, getSym: (id: string) => SymbolDef, official: unknown, custom: unknown, reference: CompareReference | null): CompareResult {
  const nl = netlistOf(doc, getSym, official, custom);
  if (!reference) return { ...compareDocument(doc, getSym, nl), current: 'both' };
  const s = useEditor.getState();
  const refSym = (id: string) => resolveSymbol(id, reference.doc.symbols, s.officialLibrary, s.customLibrary);
  return compareWithReference({ doc: reference.doc, getSym: refSym, nl: extractNetlist(reference.doc, refSym) }, { doc, getSym, nl });
}

/** The comparison of the current document while the panel is open (null otherwise). */
export function useComparison(): CompareResult | null {
  const open = useCompare((s) => s.open);
  const reference = useCompare((s) => s.reference);
  const doc = useEditor((s) => s.doc);
  const getSym = useEditor((s) => s.getSym);
  const official = useEditor((s) => s.officialLibrary);
  const custom = useEditor((s) => s.customLibrary);
  return useMemo(() => (open ? compareNow(doc, getSym, official, custom, reference) : null), [open, doc, getSym, official, custom, reference]);
}

export function openCompare() {
  useEditor.getState().setConnectionsOpen(false);
  useCompare.getState().setOpen(true);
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
 * the reference of the comparison.
 */
export async function startExperiment(t: ExperimentTemplate, which: 'schematic' | 'breadboard', confirmDiscard: () => boolean): Promise<boolean> {
  const s = useEditor.getState();
  if (!confirmDiscard()) return false;
  try {
    const [own, ref] = await Promise.all([templateText(t[which]), templateText(t.schematic)]);
    const doc = parseProject(own).doc;
    s.loadDocument(doc, { fileName: `${t.id}-my-build.schematic.json`, dirty: true });
    s.setRefImage(null);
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

/** Components of a finding that are in the current document. */
export function findingIds(f: Finding, current: CompareResult['current']): string[] {
  return [...new Set([...(current !== 'breadboard' ? f.schematic : []), ...(current !== 'schematic' ? f.breadboard : [])])];
}

/** Select what a finding is about, highlight the breadboard strip and frame it (no document change). */
export function focusFinding(i: number, r: CompareResult) {
  const f = r.findings[i];
  if (!f) return;
  useCompare.getState().setFocused(i);
  const s = useEditor.getState();
  const ids = findingIds(f, r.current);
  s.setSelection(ids);
  const hole = r.current !== 'schematic' ? f.holes?.[0] : undefined;
  s.setNetHighlight(hole ? { terminal: hole } : null);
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
