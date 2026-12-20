// Test helper (V2): the official EIM instrument symbols, loaded from public/library like the app
// loads them. Not imported by the app.

import type { SymbolDef } from '../types';
import { parseSymbolFile } from '../library/symbolFiles';
import { registerSymbols } from './testkit';

const RAW = Object.fromEntries(
  Object.entries(import.meta.glob('/public/library/eim/**/*.symbol.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>).map(([k, v]) => [
    k.replace(/^\/public\//, ''),
    v,
  ]),
);

const load = (path: string): SymbolDef => {
  const raw = RAW[`library/eim/${path}.symbol.json`];
  if (!raw) throw new Error(`no symbol file ${path}`);
  return parseSymbolFile(raw);
};

export const MEGO = load('instruments/mego');
export const VEGO = load('instruments/vego');
export const ZOOLARK = load('instruments/zoolark');
export const MEGO_DUAL = load('circuit-modules/mego-dual');
registerSymbols(MEGO, VEGO, ZOOLARK, MEGO_DUAL);
