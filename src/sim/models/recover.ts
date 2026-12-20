// Recovering parts that lost their simulation model by accident (V2). Pure.
//
// Before the fix in 381d19f, Properties → "Edit pins…" → Apply WITHOUT any change replaced a
// Standard Library IC (e.g. the NE555 Timer) by an identical custom IC with a new id, which has no
// simulation model. Such a copy is recognised only when it is the built-in definition exactly
// (same name, reference prefix, pins with ids, positions and names, body and IC layout): then
// nothing about it was customised and restoring the built-in symbol changes no pin, wire or
// drawing. Anything edited (a pin renamed, moved, added, the name changed …) is a genuine custom
// IC: it is never given a model, automatically or otherwise.
//
// Recovery is offered, never applied automatically: the user restores it (one undoable step).

import type { SymbolDef } from '../../types';
import { BUILTIN_SYMBOLS } from '../../library/builtin/symbols';

/**
 * Everything that defines what a part looks like and how it connects: name, reference prefix,
 * pins (ids, positions, names), body, bounds, texts. Left out: the id and the library bookkeeping
 * the old Apply changed without changing the part (category, kind, keywords, the default value
 * for NEW instances, the generator's copy of the spec). Each placed instance keeps its own value.
 */
function shape(sym: SymbolDef): string {
  const { id: _id, category: _c, kind: _k, official: _o, library: _l, sim: _s, keywords: _kw, defaultValue: _dv, ic: _ic, ...rest } = sym as SymbolDef & { kind?: unknown; keywords?: unknown };
  return JSON.stringify(rest, (_k2, v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, v[k]])) : v,
  );
}

/** Built-in ICs with a simulation model (the only ones a copy can be restored to). */
const MODELLED_ICS = BUILTIN_SYMBOLS.filter((s) => s.ic && s.sim);
let shapes: Map<string, SymbolDef> | null = null;

/**
 * The built-in symbol a custom IC is an unchanged copy of, or null (not an IC copy, already the
 * built-in, an official symbol, or customised in any way).
 */
export function builtinTwin(sym: SymbolDef): SymbolDef | null {
  if (!sym.ic || sym.official || MODELLED_ICS.some((b) => b.id === sym.id)) return null;
  shapes ??= new Map(MODELLED_ICS.map((b) => [shape(b), b]));
  return shapes.get(shape(sym)) ?? null;
}
