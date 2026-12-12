import { useMemo } from 'react';
import type { SymbolDef } from '../types';
import { useEditor } from '../store/editorStore';
import { BUILTIN_SYMBOLS, CATEGORIES } from './builtin/symbols';

export interface LibraryLists {
  /** Standard Library: built-ins followed by official repository symbols. */
  standard: SymbolDef[];
  /** My Library (browser storage), sorted by name. */
  mine: SymbolDef[];
  all: SymbolDef[];
}

export function useLibraryLists(): LibraryLists {
  const official = useEditor((s) => s.officialLibrary);
  const custom = useEditor((s) => s.customLibrary);
  return useMemo(() => {
    const byName = (a: SymbolDef, b: SymbolDef) => a.name.localeCompare(b.name);
    const standard = [...BUILTIN_SYMBOLS, ...Object.values(official).sort(byName)];
    const mine = Object.values(custom).sort(byName);
    return { standard, mine, all: [...standard, ...mine] };
  }, [official, custom]);
}

/** Standard Library category a symbol is listed under (unknown categories → Other Components). */
export function standardCategory(s: SymbolDef): string {
  return CATEGORIES.includes(s.category) ? s.category : 'Other Components';
}

/** Group symbols by category: known categories in display order first, then others A–Z. */
export function groupByCategory(list: SymbolDef[], categoryOf: (s: SymbolDef) => string = (s) => s.category || 'Other'): [string, SymbolDef[]][] {
  const m = new Map<string, SymbolDef[]>();
  for (const s of list) {
    const c = categoryOf(s);
    m.set(c, [...(m.get(c) ?? []), s]);
  }
  const rank = (c: string) => {
    const i = CATEGORIES.indexOf(c);
    return i < 0 ? CATEGORIES.length : i;
  };
  return [...m].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
}
