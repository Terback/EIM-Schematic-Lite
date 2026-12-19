// Zoolark's oscilloscope channels in the waveform viewer (V2 Milestone 5). Pure.
// Each connected channel becomes a voltage "probe" (channel to its own ground pin) that exists only
// for the viewer: never stored in `doc.probes`, never saved, never exported.

import type { Probe, SchematicDoc, SymbolDef } from '../../types';
import type { SimResult } from '../analyze';
import { partName } from '../netlist/identity';

/** Probe ids of scope channels start with this (document probe ids never do). */
export const SCOPE_PREFIX = 'scope:';
/** Channel colours in the viewer (the CH1 / CH2 terminal colours, darkened for a white plot). */
export const SCOPE_TRACE_COLORS = { ch1: '#d29b00', ch2: '#0ea5b7' } as const;

export interface ScopeRow {
  p: Probe;
  name: string;
  color: string;
}

export function scopeProbes(doc: SchematicDoc, getSym: (id: string) => SymbolDef, res: SimResult | null): ScopeRow[] {
  if (!res) return [];
  const out: ScopeRow[] = [];
  for (const c of doc.components) {
    const z = res.parts.get(c.id)?.inst?.zoolark;
    if (!z) continue;
    const name = partName(c, getSym(c.symbolId));
    for (const ch of ['ch1', 'ch2'] as const) {
      if (z[ch] === undefined) continue;
      out.push({
        p: { id: `${SCOPE_PREFIX}${c.id}:${ch}`, kind: 'voltage', component: c.id, pin: ch, ref: { component: c.id, pin: `gnd-${ch}` } },
        name: `${name} ${ch.toUpperCase()}`,
        color: SCOPE_TRACE_COLORS[ch],
      });
    }
  }
  return out;
}
