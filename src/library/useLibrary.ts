import { useMemo } from 'react';
import type { SymbolDef } from '../types';
import { useEditor } from '../store/editorStore';
import { BUILTIN_SYMBOLS, CATEGORIES, EIM_CATEGORIES } from './builtin/symbols';
import { BREADBOARD_SYMBOLS } from './breadboard/parts';

export interface LibraryLists {
  /** Standard Library: built-ins followed by official repository symbols. */
  standard: SymbolDef[];
  /** Breadboard Library: physical illustrations (built-in, generated in code). */
  breadboard: SymbolDef[];
  /** EIM Library: official EIM products (public/library/eim/). */
  eim: SymbolDef[];
  /** My Library (browser storage), sorted by name. */
  mine: SymbolDef[];
  all: SymbolDef[];
}

export function useLibraryLists(): LibraryLists {
  const official = useEditor((s) => s.officialLibrary);
  const custom = useEditor((s) => s.customLibrary);
  return useMemo(() => {
    const byName = (a: SymbolDef, b: SymbolDef) => a.name.localeCompare(b.name);
    const off = Object.values(official).sort(byName);
    const standard = [...BUILTIN_SYMBOLS, ...off.filter((s) => s.library !== 'eim')];
    const eim = off.filter((s) => s.library === 'eim');
    const mine = Object.values(custom).sort(byName);
    return { standard, breadboard: BREADBOARD_SYMBOLS, eim, mine, all: [...standard, ...BREADBOARD_SYMBOLS, ...eim, ...mine] };
  }, [official, custom]);
}

/** Standard Library category a symbol is listed under (unknown categories → Other Components). */
export function standardCategory(s: SymbolDef): string {
  return CATEGORIES.includes(s.category) ? s.category : 'Other Components';
}

/** EIM Library category a symbol is listed under (its own category; Instruments if it has none). */
export function eimCategory(s: SymbolDef): string {
  return s.category || EIM_CATEGORIES[0];
}

/** Group symbols by category: known categories in display order first, then others A–Z. */
export function groupByCategory(
  list: SymbolDef[],
  categoryOf: (s: SymbolDef) => string = (s) => s.category || 'Other',
  order: string[] = CATEGORIES,
): [string, SymbolDef[]][] {
  const m = new Map<string, SymbolDef[]>();
  for (const s of list) {
    const c = categoryOf(s);
    m.set(c, [...(m.get(c) ?? []), s]);
  }
  const rank = (c: string) => {
    const i = order.indexOf(c);
    return i < 0 ? order.length : i;
  };
  return [...m].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
}
