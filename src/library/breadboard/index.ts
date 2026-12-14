import type { ComponentInstance, Point, SymbolDef } from '../../types';
import { worldToLocal } from '../../editor/geometry/orientation';
import { holeAtLocal, type BreadboardKind, type Hole } from './geometry';
import { BREADBOARD_SYMBOLS, DIP_VARIANTS } from './parts';

export { BREADBOARD_CATEGORIES, BREADBOARD_SYMBOLS, DIP_PIN_COUNTS, dipSymbolId } from './parts';
export { BREADBOARD_PITCH_MM, PITCH, UNITS_PER_MM, breadboardLayout } from './geometry';

/** Every Breadboard Library definition, including the unlisted DIP pin-count variants. */
export const BREADBOARD_ALL: SymbolDef[] = [...BREADBOARD_SYMBOLS, ...DIP_VARIANTS];

export const isBreadboard = (sym: SymbolDef): boolean => sym.physical?.kind === 'breadboard';
export const isPhysicalPart = (sym: SymbolDef): boolean => sym.physical?.kind === 'part';

/**
 * Can this symbol be inserted into a breadboard? Physical parts, MEGO and MEGO Dual (their four
 * terminals are 2.54 mm apart in pairs, on the common pitch, matching the power rails).
 */
export const isMountable = (sym: SymbolDef): boolean => isPhysicalPart(sym) || sym.instrument?.type === 'mego' || sym.instrument?.type === 'mego-dual';

/**
 * Can this symbol be attached to a breadboard explicitly (without its pins in holes)? The EIM
 * development boards' Board Views: their header columns are not on the hole lattice, so they never
 * seat, but an attached board moves with the breadboard until it is detached.
 */
export const isAttachable = (sym: SymbolDef): boolean => sym.instrument?.type === 'board' && sym.representation === 'illustration';

export function breadboardKind(sym: SymbolDef): BreadboardKind | null {
  if (!isBreadboard(sym)) return null;
  return sym.id === 'bb-full-830' ? 'full' : 'half';
}

/** The hole of breadboard `board` (with symbol `sym`) at world point p, if any. */
export function holeAt(board: ComponentInstance, sym: SymbolDef, p: Point, eps = 0.05): Hole | null {
  const kind = breadboardKind(sym);
  if (!kind) return null;
  // Breadboards are never resized (the size control is disabled), but stay correct if they were.
  return holeAtLocal(kind, worldToLocal(p, board), eps / (board.scale && board.scale > 0 ? board.scale : 1));
}
