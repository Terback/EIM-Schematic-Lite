// Pinned probes (V2 Milestone 2, design §20.3 / D17). Pure.
//
// A pinned probe is document data: WHERE to measure (a terminal for a voltage, a part for a
// current) and how to show it (label, colour). Its VALUE is never stored: it is read from the
// running simulation. Temporary (hover) probes are not data at all.

import type { Probe, SchematicDoc } from '../types';
import type { GetSym } from '../editor/tools/docOps';
import { instancePins } from '../editor/geometry/leads';
import { newId } from '../utils/id';
import { partName } from './netlist/identity';
import type { Netlist } from './netlist/types';
import { terminalKey } from './netlist/identity';
import type { SimResult } from './analyze';
import { formatSi } from './models/values';

export const PROBE_COLORS = ['#2563eb', '#dc2626', '#16a34a', '#9333ea', '#ea580c', '#0891b2'];

const sameTarget = (a: Probe, b: Probe) => a.kind === b.kind && a.component === b.component && (a.pin ?? '') === (b.pin ?? '') && (a.ref?.component ?? '') === (b.ref?.component ?? '') && (a.ref?.pin ?? '') === (b.ref?.pin ?? '');

/**
 * Keep probes consistent with the drawing (run by `store.commit`, same history step): drop probes
 * whose part or pin is gone and duplicates; a reference terminal that is gone is dropped from the
 * probe. Parts whose symbol cannot be resolved keep their probes. Same object when unchanged.
 */
export function pruneProbes(doc: SchematicDoc, getSym: GetSym): SchematicDoc {
  const list = doc.probes;
  if (!list?.length) return doc;
  const byId = new Map(doc.components.map((c) => [c.id, c]));
  const hasPin = (component: string, pin: string | undefined) => {
    const c = byId.get(component);
    if (!c) return false;
    if (pin === undefined) return true;
    const sym = getSym(c.symbolId);
    return !sym.pins.length || instancePins(c, sym).some((p) => p.id === pin);
  };
  let changed = false;
  const keep: Probe[] = [];
  for (const p of list) {
    if (!hasPin(p.component, p.kind === 'voltage' ? p.pin : undefined) || (p.kind === 'voltage' && !p.pin) || keep.some((k) => sameTarget(k, p))) {
      changed = true;
      continue;
    }
    if (p.ref && !hasPin(p.ref.component, p.ref.pin)) {
      const { ref: _r, ...rest } = p;
      keep.push(rest);
      changed = true;
      continue;
    }
    keep.push(p);
  }
  if (!changed) return doc;
  const { probes: _p, ...rest } = doc;
  return keep.length ? { ...rest, probes: keep } : rest;
}

/** Automatic probe name: V(R1.2), V(R1.2, R2.1), I(R1). */
export function autoProbeLabel(p: Probe, doc: SchematicDoc, getSym: GetSym): string {
  const name = (id: string) => {
    const c = doc.components.find((x) => x.id === id);
    return c ? partName(c, getSym(c.symbolId)) : '?';
  };
  if (p.kind === 'current') return `I(${name(p.component)})`;
  const a = `${name(p.component)}.${p.pin}`;
  return p.ref ? `V(${a}, ${name(p.ref.component)}.${p.ref.pin})` : `V(${a})`;
}

export const probeLabel = (p: Probe, doc: SchematicDoc, getSym: GetSym) => p.label?.trim() || autoProbeLabel(p, doc, getSym);

/** Same target already probed? Returns its id. */
export function findProbe(doc: SchematicDoc, target: Omit<Probe, 'id'>): string | undefined {
  return doc.probes?.find((p) => sameTarget(p, { ...target, id: '' }))?.id;
}

/** Add a probe for `target`, or remove the existing one (toggle). Returns the new document. */
export function toggleProbe(doc: SchematicDoc, target: Omit<Probe, 'id'>): SchematicDoc {
  const existing = findProbe(doc, target);
  if (existing) return removeProbe(doc, existing);
  const used = new Set((doc.probes ?? []).map((p) => p.color));
  const color = PROBE_COLORS.find((c) => !used.has(c)) ?? PROBE_COLORS[(doc.probes?.length ?? 0) % PROBE_COLORS.length];
  return { ...doc, probes: [...(doc.probes ?? []), { id: newId('probe'), ...target, color }] };
}

export function removeProbe(doc: SchematicDoc, id: string): SchematicDoc {
  const keep = (doc.probes ?? []).filter((p) => p.id !== id);
  const { probes: _p, ...rest } = doc;
  return keep.length ? { ...rest, probes: keep } : rest;
}

export function updateProbe(doc: SchematicDoc, id: string, patch: Partial<Pick<Probe, 'label' | 'color' | 'hidden' | 'tagOffset'>>): SchematicDoc {
  return {
    ...doc,
    probes: (doc.probes ?? []).map((p) => {
      if (p.id !== id) return p;
      const n = { ...p, ...patch };
      if (!n.label?.trim()) delete n.label;
      else n.label = n.label.trim().slice(0, 40);
      if (!n.hidden) delete n.hidden;
      if (!n.tagOffset || (!n.tagOffset.x && !n.tagOffset.y)) delete n.tagOffset;
      return n;
    }),
  };
}

export interface ProbeReading {
  /** Display text: "2.500 V", "1.250 mA", "floating", "—". */
  text: string;
  value: number;
  ok: boolean;
}

const stateText = (s: string) => (s === 'floating' ? 'floating' : s === 'failed' ? '—' : 'not simulated');

/** Value of a probe from a simulation result (never stored). */
export function probeReading(p: Probe, nl: Netlist, res: SimResult): ProbeReading {
  if (p.kind === 'current') {
    const r = res.parts.get(p.component);
    if (!r) return { text: 'not simulated', value: NaN, ok: false };
    if (r.state !== 'ok' || r.i === undefined) return { text: stateText(r.state), value: NaN, ok: false };
    return { text: formatSi(r.i, 'A'), value: r.i, ok: true };
  }
  const at = (component: string, pin: string) => {
    const net = nl.netOfTerminal.get(terminalKey({ component, pin }));
    return net === undefined ? { v: NaN, s: 'off' } : { v: res.netV[net], s: res.netState[net] };
  };
  const a = at(p.component, p.pin ?? '');
  const b = p.ref ? at(p.ref.component, p.ref.pin) : { v: 0, s: 'ok' };
  if (a.s !== 'ok') return { text: stateText(a.s), value: NaN, ok: false };
  if (b.s !== 'ok') return { text: stateText(b.s), value: NaN, ok: false };
  const v = a.v - b.v;
  return { text: formatSi(v, 'V'), value: v, ok: true };
}
