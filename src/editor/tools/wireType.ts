// v0.9.4 Automatic Wire Type: which kind of wire a new wire becomes, decided once from the
// anchor it starts on (never from the canvas region). Pure and DOM-free.

import type { Point, SchematicDoc, SymbolDef } from '../../types';
import { pinWorldPositions } from '../geometry/bounds';
import { samePoint } from '../geometry/snap';
import { wireAt } from '../geometry/hitTest';

export type WireType = 'auto' | 'schematic' | 'jumper';
export type GetSym = (id: string) => SymbolDef;

/** Kind of the starting anchor, for the status bar and tests. */
export type StartKind = 'hole' | 'physical' | 'product' | 'symbol' | 'block' | 'jumper-wire' | 'schematic-wire' | 'label' | 'junction' | 'none';

/**
 * Physical parts, Board Views, circuit modules and instrument terminals are breadboard-style
 * objects (jumper wires); schematic symbols and Block Diagrams are schematic objects.
 */
export function symbolWireKind(sym: SymbolDef): 'hole' | 'physical' | 'product' | 'symbol' | 'block' {
  if (sym.physical?.kind === 'breadboard') return 'hole';
  if (sym.physical) return 'physical';
  if (sym.representation === 'block') return 'block';
  if (sym.instrument) return 'product';
  return 'symbol';
}

/**
 * What the point `p` is: a pin / hole of a component (parts before boards, so a part seated in
 * a hole counts as the part), else a wire (its style), else a net label or an explicit junction.
 */
export function startKind(doc: SchematicDoc, p: Point, getSym: GetSym): StartKind {
  let hole = false;
  for (const c of doc.components) {
    const sym = getSym(c.symbolId);
    if (!pinWorldPositions(c, sym).some((q) => samePoint(q, p))) continue;
    const k = symbolWireKind(sym);
    if (k === 'hole') hole = true;
    else return k;
  }
  if (hole) return 'hole';
  const wid = wireAt(doc, p, 0.01);
  if (wid) return doc.wires.find((w) => w.id === wid)?.style === 'jumper' ? 'jumper-wire' : 'schematic-wire';
  if (doc.texts.some((t) => t.kind === 'label' && samePoint(t, p))) return 'label';
  if (doc.junctions.some((j) => samePoint(j, p))) return 'junction';
  return 'none';
}

/** Auto: is a wire starting at `p` a jumper wire? A start on nothing is a schematic wire. */
export function autoIsJumper(doc: SchematicDoc, p: Point, getSym: GetSym): boolean {
  const k = startKind(doc, p, getSym);
  return k === 'hole' || k === 'physical' || k === 'product' || k === 'jumper-wire';
}
