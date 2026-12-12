import type { SymbolDef } from '../types';
import { parseSymbolDef, portableSymbol } from '../persistence/serialize';
import {
  checkSymbol,
  LIBRARY_FILE_FORMAT,
  LIBRARY_SCHEMA_VERSION,
  SAFE_ID,
  SYMBOL_FILE_FORMAT,
  checkSymbolFile,
} from './symbolCheck';

// Exchange formats for symbols (.symbol.json) and whole libraries (.library.json).
// Exports contain the complete definition (IC spec, original SVG artwork, pins/anchors with
// their ids, metadata) so a symbol round-trips exactly. Imports are validated (rejecting unsafe
// markup, external references and bad numbers) and then sanitised.

const APP = 'EIM Schematic Lite';
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

export function symbolToFile(sym: SymbolDef): string {
  return JSON.stringify(
    { format: SYMBOL_FILE_FORMAT, schemaVersion: LIBRARY_SCHEMA_VERSION, app: APP, symbol: portableSymbol(sym) },
    null,
    2,
  );
}

export function libraryToFile(symbols: SymbolDef[], name = 'My Library'): string {
  return JSON.stringify(
    {
      format: LIBRARY_FILE_FORMAT,
      schemaVersion: LIBRARY_SCHEMA_VERSION,
      app: APP,
      name,
      exportedAt: new Date().toISOString(),
      symbols: symbols.map(portableSymbol),
    },
    null,
    2,
  );
}

/** File-name-safe version of a symbol name. */
export function fileStem(name: string): string {
  return (
    name
      .trim()
      .replace(/[^\w\- ]+/g, '')
      .replace(/\s+/g, '-')
      .slice(0, 60) || 'symbol'
  );
}

/** Parse a .symbol.json file; throws an Error with a readable reason if it is invalid. */
export function parseSymbolFile(text: string): SymbolDef {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Not a valid JSON file.');
  }
  const { errors, symbol } = checkSymbolFile(raw);
  if (errors.length || !symbol) throw new Error(`Invalid symbol file: ${errors.slice(0, 3).join('; ')}`);
  const sym = parseSymbolDef(symbol);
  if (!sym) throw new Error('Invalid symbol file.');
  return sym;
}

export interface InvalidEntry {
  label: string;
  reason: string;
}

/** Parse a .library.json pack. Valid symbols are returned; invalid ones are listed with a reason. */
export function parseLibraryFile(text: string): { name: string; symbols: SymbolDef[]; invalid: InvalidEntry[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Not a valid JSON file.');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('Not a library file.');
  const o = raw as Record<string, unknown>;
  if (o.format !== LIBRARY_FILE_FORMAT) throw new Error(`Not a library file (format must be "${LIBRARY_FILE_FORMAT}").`);
  if (o.schemaVersion !== LIBRARY_SCHEMA_VERSION) throw new Error(`Unsupported library schemaVersion ${String(o.schemaVersion)}.`);
  if (!Array.isArray(o.symbols)) throw new Error('Library file has no symbols list.');
  const symbols: SymbolDef[] = [];
  const invalid: InvalidEntry[] = [];
  const seen = new Set<string>();
  o.symbols.forEach((s, i) => {
    const rec = typeof s === 'object' && s !== null ? (s as Record<string, unknown>) : {};
    const label = typeof rec.name === 'string' && rec.name ? rec.name : typeof rec.id === 'string' ? rec.id : `#${i + 1}`;
    const errors = checkSymbol(s);
    if (errors.length) return void invalid.push({ label, reason: errors.slice(0, 2).join('; ') });
    const sym = parseSymbolDef(s);
    if (!sym) return void invalid.push({ label, reason: 'invalid symbol' });
    if (seen.has(sym.id)) return void invalid.push({ label, reason: `duplicate id "${sym.id}" in the pack` });
    seen.add(sym.id);
    symbols.push(sym);
  });
  return { name: typeof o.name === 'string' ? o.name : 'Library', symbols, invalid };
}

/** A fresh id derived from `id` that is not in `taken` (e.g. "my-sym" → "my-sym-2"). */
export function uniqueSymbolId(id: string, taken: (id: string) => boolean): string {
  const base = id.replace(/-\d+$/, '').slice(0, 70) || 'symbol';
  for (let n = 2; n < 100000; n++) {
    const c = `${base}-${n}`;
    if (SAFE_ID.test(c) && !taken(c)) return c;
  }
  return `${base}-${Date.now().toString(36)}`;
}

/** Copy of a symbol under a new id (IC spec follows). Pin ids are unchanged. */
export function withSymbolId(sym: SymbolDef, id: string, name?: string): SymbolDef {
  const out: SymbolDef = { ...portableSymbol(sym), id, ...(name ? { name } : {}) };
  if (out.ic) out.ic = { ...out.ic, id, ...(name ? { name } : {}) };
  return out;
}

export type ConflictKind = 'none' | 'mine' | 'protected';

/**
 * How an incoming symbol relates to existing ones: no conflict, same id as a My Library symbol
 * (may be replaced), or same id as a built-in / Standard Library symbol (never replaced).
 */
export function conflictOf(id: string, mine: Record<string, SymbolDef>, isProtected: (id: string) => boolean): ConflictKind {
  if (isProtected(id)) return 'protected';
  return mine[id] ? 'mine' : 'none';
}

export type Resolution = 'replace' | 'keep-both' | 'skip';

export interface ImportPlanResult {
  toSave: SymbolDef[];
  imported: string[];
  replaced: string[];
  renamed: string[];
  skipped: string[];
}

/**
 * Decide what to write to My Library for a batch of incoming symbols.
 * `resolve(sym, kind)` chooses for conflicts; protected (official / built-in) ids can never be
 * replaced — 'replace' is treated as 'keep-both' for them. Nothing is ever deleted.
 */
export function planImport(
  incoming: SymbolDef[],
  mine: Record<string, SymbolDef>,
  isProtected: (id: string) => boolean,
  resolve: (sym: SymbolDef, kind: Exclude<ConflictKind, 'none'>) => Resolution,
): ImportPlanResult {
  const r: ImportPlanResult = { toSave: [], imported: [], replaced: [], renamed: [], skipped: [] };
  const used = new Set(Object.keys(mine));
  const taken = (id: string) => used.has(id) || isProtected(id);
  for (const sym of incoming) {
    const kind = conflictOf(sym.id, mine, isProtected);
    if (kind === 'none' && !used.has(sym.id)) {
      r.toSave.push(sym);
      r.imported.push(sym.name);
      used.add(sym.id);
      continue;
    }
    let how = resolve(sym, kind === 'none' ? 'mine' : kind);
    if (how === 'replace' && kind === 'protected') how = 'keep-both';
    if (how === 'skip') {
      r.skipped.push(sym.name);
    } else if (how === 'replace') {
      r.toSave.push(sym);
      r.replaced.push(sym.name);
    } else {
      const id = uniqueSymbolId(sym.id, taken);
      used.add(id);
      r.toSave.push(withSymbolId(sym, id, `${sym.name} (copy)`));
      r.renamed.push(sym.name);
    }
  }
  return r;
}
