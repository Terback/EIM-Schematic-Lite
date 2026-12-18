// Finding nets from editor objects (highlighting, probes). Anchors are stable ids, so a
// highlight survives edits: it is re-resolved against each new extraction.

import type { Point } from '../../types';
import { terminalKey } from './identity';
import type { Net, Netlist, TerminalRef } from './types';

/** What a net highlight / probe is attached to: a stable object id, never a net index. */
export type NetAnchor = { terminal: TerminalRef } | { wire: string } | { label: string } | { junction: string };

export function netOfAnchor(nl: Netlist, a: NetAnchor): Net | null {
  let i: number | undefined;
  if ('terminal' in a) i = nl.netOfTerminal.get(terminalKey(a.terminal));
  else if ('wire' in a) i = nl.netOfWire.get(a.wire);
  else if ('label' in a) i = nl.netOfLabel.get(a.label);
  else i = nl.netOfJunction.get(a.junction);
  return i === undefined ? null : nl.nets[i];
}

/** The pin of a part nearest to `p` within `tol` (world units). */
export function netAtPoint(nl: Netlist, component: string, p: Point, tol: number): { terminal: TerminalRef; net: Net } | null {
  const ct = nl.components.find((c) => c.component === component);
  let best: { pin: string; net: number; d: number } | null = null;
  for (const pin of ct?.pins ?? []) {
    const d = Math.hypot(pin.at.x - p.x, pin.at.y - p.y);
    if (d <= tol && (!best || d < best.d)) best = { pin: pin.pin, net: pin.net, d };
  }
  if (!best) return null;
  return { terminal: { component, pin: best.pin }, net: nl.nets[best.net] };
}

/** Pin positions of a net (for drawing), from the per-component table. */
export function netMembers(nl: Netlist, net: Net): { terminal: TerminalRef; at: Point }[] {
  const out: { terminal: TerminalRef; at: Point }[] = [];
  for (const ct of nl.components) {
    for (const pin of ct.pins) if (pin.net === net.index) out.push({ terminal: { component: ct.component, pin: pin.pin }, at: pin.at });
  }
  return out;
}
