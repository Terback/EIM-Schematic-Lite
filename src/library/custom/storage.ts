import type { SymbolDef } from '../../types';
import { useEditor } from '../../store/editorStore';
import { isProtectedId } from '../official';
import { portableSymbol } from '../../persistence/serialize';
import { STORAGE_NS, storageKey } from '../../persistence/storageKeys';

// Persistent custom symbol library. IndexedDB (no size worries for imported SVGs),
// with a localStorage fallback for browsers/contexts where IndexedDB is unavailable.

const DB_NAME = STORAGE_NS;
const STORE = 'symbols';
const LS_KEY = storageKey('custom-symbols');

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no indexedDB'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => {
      db.close();
      resolve(req.result);
    };
    t.onerror = () => {
      db.close();
      reject(t.error);
    };
  });
}

function lsRead(): SymbolDef[] {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) ?? '[]') as SymbolDef[];
  } catch {
    return [];
  }
}

export async function loadCustomSymbols(): Promise<SymbolDef[]> {
  try {
    return await tx<SymbolDef[]>('readonly', (s) => s.getAll() as IDBRequest<SymbolDef[]>);
  } catch {
    return lsRead();
  }
}

async function putSymbol(sym: SymbolDef): Promise<void> {
  try {
    await tx('readwrite', (s) => s.put(sym));
  } catch {
    localStorage.setItem(LS_KEY, JSON.stringify([...lsRead().filter((x) => x.id !== sym.id), sym]));
  }
}

async function removeSymbol(id: string): Promise<void> {
  try {
    await tx('readwrite', (s) => s.delete(id));
  } catch {
    localStorage.setItem(LS_KEY, JSON.stringify(lsRead().filter((x) => x.id !== id)));
  }
}

/** Load the library into the store (call once at startup). */
export async function initCustomLibrary(): Promise<void> {
  const list = await loadCustomSymbols();
  useEditor.getState().setCustomLibrary(Object.fromEntries(list.map((s) => [s.id, s])));
}

/** Save to My Library. Built-in / Standard Library ids are refused (they are read-only). */
export async function saveCustomSymbol(sym: SymbolDef): Promise<void> {
  if (isProtectedId(sym.id)) throw new Error(`"${sym.name}" is a Standard Library symbol and cannot be overwritten.`);
  sym = portableSymbol(sym);
  await putSymbol(sym);
  const s = useEditor.getState();
  s.setCustomLibrary({ ...s.customLibrary, [sym.id]: sym });
}

export async function deleteCustomSymbol(id: string): Promise<void> {
  await removeSymbol(id);
  const s = useEditor.getState();
  const next = { ...s.customLibrary };
  delete next[id];
  s.setCustomLibrary(next);
}

/** Add symbols from an opened project to the local library if they are not there yet. */
export async function mergeIntoLibrary(symbols: SymbolDef[]): Promise<void> {
  const s = useEditor.getState();
  for (const sym of symbols) {
    if (isProtectedId(sym.id) || s.customLibrary[sym.id]) continue;
    await saveCustomSymbol(sym);
  }
}
