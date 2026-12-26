// Simulation panel (V2.2.1): which circuit each interactive row belongs to. Pure.
//
// A document may hold the same circuit twice, as a schematic and as a breadboard build (the
// Example Library opens both). Their controls used to be one list sorted by reference, so
// "S1" of the schematic sat next to "S1 · breadboard" and the wrong circuit was easy to operate.
// When both views exist, the panel shows one collapsible group per view; ownership comes from
// the GEOMETRIC view split (`viewsOf`: a part touching a breadboard hole, or a physical part, is
// the build), never from names. A single-view document keeps one plain list.
//
// The two circuits stay independent: grouping only changes where a row is shown, never what a
// control does or which part it acts on.

import type { ComponentInstance, SchematicDoc, SymbolDef } from '../../types';
import { simBindingOf } from '../models/compile';
import { naturalCompare, partName } from '../netlist/identity';
import type { Views } from '../netlist/views';
import { viewsOf } from '../verify/compare';

export type ViewKey = 'schematic' | 'breadboard';

export interface ControlRow {
  c: ComponentInstance;
  model: string;
  name: string;
}

export interface ControlGroup {
  /** null = a single-view document: one plain list without a group header. */
  view: ViewKey | null;
  instruments: ControlRow[];
  controls: ControlRow[];
}

export const VIEW_TITLE: Record<ViewKey, string> = { schematic: 'Schematic', breadboard: 'Breadboard' };

const INSTRUMENT_MODELS = new Set(['mego', 'mego-dual', 'vego', 'zoolark']);
const CONTROL_MODELS = new Set(['switch', 'spdt', 'slide', 'pushbutton', 'potentiometer']);

type GetSym = (id: string) => SymbolDef;

const viewCache = new WeakMap<SchematicDoc, Views>();

/** The geometric view split of `doc`, cached per document object. */
export function docViews(doc: SchematicDoc, getSym: GetSym): Views {
  let v = viewCache.get(doc);
  if (!v) viewCache.set(doc, (v = viewsOf(doc, getSym)));
  return v;
}

/** True when the document holds both a schematic and a breadboard build (boards alone are no build). */
export function hasBothViews(v: Views): boolean {
  if (!v.schematic.size) return false;
  for (const id of v.breadboard) if (!v.boards.has(id)) return true;
  return false;
}

/** Interactive rows of the document, sorted by name (document order for equal names). */
export function simRows(doc: SchematicDoc, getSym: GetSym): { instruments: ControlRow[]; controls: ControlRow[] } {
  const rows = doc.components
    .map((c) => ({ c, model: simBindingOf(getSym(c.symbolId), c)?.model ?? '', name: partName(c, getSym(c.symbolId)) }))
    .sort((a, b) => naturalCompare(a.name, b.name));
  return { instruments: rows.filter((r) => INSTRUMENT_MODELS.has(r.model)), controls: rows.filter((r) => CONTROL_MODELS.has(r.model)) };
}

/**
 * Rows grouped by circuit: [schematic, breadboard] when the document holds both views (a group
 * without rows is left out), otherwise one group with `view` null. Pass `rows` to group a list
 * computed elsewhere.
 */
export function controlGroups(doc: SchematicDoc, getSym: GetSym, rows = simRows(doc, getSym)): ControlGroup[] {
  if (!rows.instruments.length && !rows.controls.length) return [];
  const v = docViews(doc, getSym);
  if (!hasBothViews(v)) return [{ view: null, ...rows }];
  const of = (r: ControlRow): ViewKey => (v.breadboard.has(r.c.id) ? 'breadboard' : 'schematic');
  return (['schematic', 'breadboard'] as const)
    .map((view) => ({ view, instruments: rows.instruments.filter((r) => of(r) === view), controls: rows.controls.filter((r) => of(r) === view) }))
    .filter((g) => g.instruments.length || g.controls.length);
}
