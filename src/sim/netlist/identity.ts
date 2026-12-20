// Stable electrical identities and their human-readable names.

import type { ComponentInstance, SymbolDef } from '../../types';
import type { TerminalRef } from './types';

const SEP = '\u0001';

/** Map key of a terminal (component id + pin id; ids may contain any printable character). */
export const terminalKey = (t: TerminalRef): string => `${t.component}${SEP}${t.pin}`;

export function parseTerminalKey(k: string): TerminalRef {
  const i = k.indexOf(SEP);
  return { component: k.slice(0, i), pin: k.slice(i + 1) };
}

export const sameTerminal = (a: TerminalRef, b: TerminalRef) => a.component === b.component && a.pin === b.pin;

/** Natural order for references and pins: R2 before R10, pin 2 before pin 10. */
export const naturalCompare = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'variant' });

/** What a student sees for a part: its reference, else the symbol name. */
export function partName(c: ComponentInstance, sym: SymbolDef): string {
  const ref = c.ref.trim();
  return ref && !ref.includes('?') ? ref : sym.name;
}

/** "R1 pin 2", "U1 pin 3 (OUT)", "MEGO1 Terminal 1 (+, red)". */
export function terminalLabel(c: ComponentInstance, sym: SymbolDef, pinId: string): string {
  const pin = sym.pins.find((p) => p.id === pinId);
  const part = partName(c, sym);
  const name = pin?.name?.trim();
  if (!name || name === pinId) return `${part} pin ${pinId}`;
  // Descriptive names (instrument terminals) read better without the id.
  if (name.length > 6 || /\s/.test(name)) return `${part} ${name}`;
  return `${part} pin ${pinId} (${name})`;
}

/** Short token used in net keys: "R1.2". */
export function terminalToken(c: ComponentInstance, sym: SymbolDef, pinId: string): string {
  return `${partName(c, sym)}.${pinId}`;
}
