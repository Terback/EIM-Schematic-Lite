// Simulation settings saved with the project (V2 Milestone 3): `doc.simSetup`. Pure.
// Absent fields are automatic / defaults; an empty setup is removed.
import type { SchematicDoc, SimSetup } from '../types';

/** The document with `patch` applied to its simulation settings (undefined values remove a field). */
export function withSimSetup(doc: SchematicDoc, patch: Partial<Record<keyof SimSetup, SimSetup[keyof SimSetup] | undefined>>): SchematicDoc {
  const next: Record<string, unknown> = { ...(doc.simSetup ?? {}) };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete next[k];
    else next[k] = v;
  }
  // 'dc' and 'op' are the defaults: not stored.
  if (next.analysis === 'dc') delete next.analysis;
  if (next.start === 'op') delete next.start;
  const { simSetup: _s, ...rest } = doc;
  return Object.keys(next).length ? { ...rest, simSetup: next as SimSetup } : rest;
}

export const analysisOf = (doc: SchematicDoc): 'dc' | 'tran' => (doc.simSetup?.analysis === 'tran' ? 'tran' : 'dc');
