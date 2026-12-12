import type { SymbolDef } from '../types';
import { useEditor } from '../store/editorStore';
import { downloadBlob } from '../persistence/projectFiles';
import { saveCustomSymbol } from './custom/storage';
import { isProtectedId } from './official';
import { fileStem, libraryToFile, symbolToFile, uniqueSymbolId, withSymbolId } from './symbolFiles';
import { LIBRARY_FILE_EXTENSION, SYMBOL_FILE_EXTENSION } from './symbolCheck';

const json = (s: string) => new Blob([s], { type: 'application/json' });

/** Download one symbol as .symbol.json (works for Standard Library and My Library symbols). */
export function exportSymbol(sym: SymbolDef) {
  downloadBlob(json(symbolToFile(sym)), `${fileStem(sym.name)}${SYMBOL_FILE_EXTENSION}`);
}

/** Download symbols as a .library.json pack. */
export function exportLibrary(symbols: SymbolDef[], name = 'My Library') {
  downloadBlob(json(libraryToFile(symbols, name)), `${fileStem(name)}${LIBRARY_FILE_EXTENSION}`);
}

/**
 * Copy a read-only symbol (built-in or Standard Library) into My Library under a new id so it
 * can be customised. The original definition is never modified.
 */
export async function duplicateToMyLibrary(sym: SymbolDef): Promise<SymbolDef> {
  const s = useEditor.getState();
  const id = uniqueSymbolId(`my-${sym.id}`, (x) => !!s.customLibrary[x] || isProtectedId(x));
  const copy: SymbolDef = { ...withSymbolId(sym, id, `${sym.name} (copy)`), kind: sym.kind === 'ic' || sym.ic ? 'ic' : 'svg' };
  await saveCustomSymbol(copy);
  s.showToast(`Copied "${sym.name}" to My Library`);
  return copy;
}
