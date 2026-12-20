// Schematic view and breadboard view of one document (V2 Milestone 7). Pure.
//
// A document may hold the same circuit twice: drawn as a schematic and built on a breadboard
// (design §4: two independent islands). A component belongs to the BREADBOARD view when it is a
// board, or when any of its pins is electrically connected to a board hole (seated parts, lead
// tips, instruments on jumper wires), or when it is a physical breadboard part (even lying off the
// board); every other component with pins belongs to the SCHEMATIC
// view. Power symbols only name nets: they are never parts of either view.
//
// `nl` must be the GEOMETRIC netlist (`extractNetlist(doc, getSym, { names: false })`): a net
// label or GND symbol in each view joins their nets by name, which must not merge the views.

import type { SchematicDoc } from '../../types';
import type { GetSym } from '../../editor/tools/docOps';
import { isBreadboard } from '../../library/breadboard';
import type { Netlist } from './types';
import { terminalKey } from './identity';

export interface Views {
  /** Component ids of the breadboard build (boards included). */
  breadboard: Set<string>;
  /** Component ids of the schematic (power symbols excluded). */
  schematic: Set<string>;
  /** Boards. */
  boards: Set<string>;
}

export function splitViews(doc: SchematicDoc, getSym: GetSym, nl: Netlist): Views {
  const boards = new Set<string>();
  for (const c of doc.components) if (isBreadboard(getSym(c.symbolId))) boards.add(c.id);
  // Nets that contain a hole of a board.
  const holeNets = new Set<number>();
  for (const n of nl.nets) if (n.terminals.some((t) => boards.has(t.component))) holeNets.add(n.index);
  const breadboard = new Set(boards);
  const schematic = new Set<string>();
  for (const c of doc.components) {
    if (boards.has(c.id)) continue;
    const sym = getSym(c.symbolId);
    if (sym.isPower || !sym.pins.length) continue;
    const onBoard = sym.pins.some((p) => {
      const net = nl.netOfTerminal.get(terminalKey({ component: c.id, pin: p.id }));
      return net !== undefined && holeNets.has(net);
    });
    // A physical breadboard part belongs to the build even where it is not plugged in.
    (onBoard || sym.physical?.kind === 'part' ? breadboard : schematic).add(c.id);
  }
  return { breadboard, schematic, boards };
}
