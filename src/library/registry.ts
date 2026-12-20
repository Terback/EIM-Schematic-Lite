import type { SymbolDef } from '../types';
import { BUILTIN_BY_ID } from './builtin/symbols';

export type SymbolMap = Record<string, SymbolDef>;

const MISSING: SymbolDef = {
  id: '__missing__',
  name: 'Missing symbol',
  category: 'Custom',
  refPrefix: 'X',
  defaultValue: '?',
  body: '<rect x="-15" y="-15" width="30" height="30" stroke-dasharray="3 2"/><line x1="-15" y1="-15" x2="15" y2="15"/>',
  pins: [],
  bounds: { x: -15, y: -15, w: 30, h: 30 },
  refPos: { x: 0, y: -22 },
  valuePos: { x: 0, y: 22 },
  kind: 'builtin',
};

/**
 * Resolve a symbol id: built-ins first, then symbols embedded in the document,
 * then the user's custom library.
 */
export function resolveSymbol(id: string, ...sources: (SymbolMap | undefined)[]): SymbolDef {
  if (BUILTIN_BY_ID[id]) return BUILTIN_BY_ID[id];
  for (const s of sources) if (s?.[id]) return s[id];
  return { ...MISSING, id };
}

/** Is this the placeholder returned for an id no library provides (V2 diagnostics)? */
export function isMissingSymbol(sym: SymbolDef): boolean {
  return sym.name === MISSING.name && sym.body === MISSING.body && !sym.pins.length;
}

export function isBuiltin(id: string): boolean {
  return !!BUILTIN_BY_ID[id];
}
