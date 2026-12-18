// DC simulation runtime (V2 Milestone 2). Session state only: running flag, latest result,
// pressed push buttons. Nothing here is document data; readings are never saved (D8 / D17).
//
// While running, every document change (value edits, switch toggles, wiring, undo / redo, also
// transient drags) schedules a recompute. Requests are coalesced: at most one solve is in flight
// and only the newest document is solved next. Each solve warm-starts from the last solution.

import { create } from 'zustand';
import { useEditor } from '../../store/editorStore';
import type { ComponentInstance } from '../../types';
import { updateComponent } from '../../editor/tools/docOps';
import { finishDc, warmStart, type SimResult } from '../analyze';
import { compileDc, simBindingOf, type Compiled } from '../models/compile';
import type { Netlist } from '../netlist/types';
import { solveAsync } from '../worker/client';
import { netlistOf } from './netUi';
import { toggleProbe } from '../probes';
import { netAtPoint } from '../netlist/query';
import type { Hit } from '../../editor/geometry/hitTest';
import type { Point } from '../../types';

export type SimRun = SimResult & { nl: Netlist; compiled: Compiled };

interface SimState {
  running: boolean;
  result: SimRun | null;
  /** Push buttons held down (runtime only). */
  pressed: ReadonlySet<string>;
  /** Wall time of the last solve (ms), for the status chip. */
  ms: number;
}

export const useSim = create<SimState>(() => ({ running: false, result: null, pressed: new Set(), ms: 0 }));

let unsubscribe: (() => void) | null = null;
let busy = false;
let dirty = false;
let warm: Map<string, number> | undefined;

function recompute() {
  if (!useSim.getState().running) return;
  if (busy) {
    dirty = true;
    return;
  }
  const s = useEditor.getState();
  const doc = s.doc;
  const nl = netlistOf(doc, s.getSym, s.officialLibrary, s.customLibrary);
  const compiled = compileDc(doc, s.getSym, nl, { pressed: useSim.getState().pressed });
  const t0 = performance.now();
  const done = (res: SimResult) => {
    if (!useSim.getState().running) return;
    warm = res.warm.size ? res.warm : warm;
    useSim.setState({ result: { ...res, nl, compiled }, ms: performance.now() - t0 });
  };
  if (!compiled.active) {
    done(finishDc(nl, compiled, null));
    return;
  }
  busy = true;
  void solveAsync(compiled.circuit, warmStart(compiled, warm)).then((sol) => {
    busy = false;
    done(finishDc(nl, compiled, sol));
    if (dirty) {
      dirty = false;
      recompute();
    }
  });
}

let scheduled = false;
/** Recompute soon (once per frame at most). */
export function scheduleSim() {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    recompute();
  });
}

export function startSim() {
  if (useSim.getState().running) return;
  useSim.setState({ running: true, result: null, pressed: new Set() });
  warm = undefined;
  unsubscribe = useEditor.subscribe((s, prev) => {
    if (s.doc !== prev.doc || s.officialLibrary !== prev.officialLibrary || s.customLibrary !== prev.customLibrary) scheduleSim();
  });
  recompute();
}

export function stopSim() {
  unsubscribe?.();
  unsubscribe = null;
  dirty = false;
  warm = undefined;
  useSim.setState({ running: false, result: null, pressed: new Set() });
  const s = useEditor.getState();
  if (s.tool.kind === 'probe') s.setTool({ kind: 'select' });
}

export const toggleSim = () => (useSim.getState().running ? stopSim() : startSim());

// ───────────── Interactive parts ─────────────

const modelOf = (c: ComponentInstance) => simBindingOf(useEditor.getState().getSym(c.symbolId))?.model;

/** Toggle a switch (SPST open / closed, SPDT throw): an ordinary undoable document edit. */
export function toggleSwitch(id: string): boolean {
  const s = useEditor.getState();
  const c = s.doc.components.find((x) => x.id === id);
  if (!c) return false;
  const m = modelOf(c);
  let config = c.config;
  if (m === 'switch') {
    const { switchClosed: _c, ...rest } = c.config ?? {};
    config = c.config?.switchClosed ? rest : { ...rest, switchClosed: true };
  } else if (m === 'spdt') {
    const { switchThrow: _t, ...rest } = c.config ?? {};
    config = c.config?.switchThrow === '3' ? rest : { ...rest, switchThrow: '3' };
  } else return false;
  if (config && !Object.keys(config).length) config = undefined;
  s.commit(updateComponent(s.doc, id, { config }));
  return true;
}

/** Set a potentiometer's wiper (0–100 %); `base` = document before a slider drag (one history step). */
export function setWiper(id: string, pct: number, transient = false) {
  const s = useEditor.getState();
  const c = s.doc.components.find((x) => x.id === id);
  if (!c) return;
  const wiper = Math.round(Math.min(100, Math.max(0, pct)));
  const { wiper: _w, ...rest } = c.config ?? {};
  const config = wiper === 50 ? (Object.keys(rest).length ? rest : undefined) : { ...rest, wiper };
  const next = updateComponent(s.doc, id, { config });
  if (transient) s.setDocTransient(next);
  else s.commit(next);
}

export function press(id: string) {
  const p = new Set(useSim.getState().pressed);
  if (p.has(id)) return;
  p.add(id);
  useSim.setState({ pressed: p });
  scheduleSim();
}

export function release(id?: string) {
  const cur = useSim.getState().pressed;
  if (!cur.size || (id && !cur.has(id))) return;
  const p = new Set(cur);
  if (id) p.delete(id);
  else p.clear();
  useSim.setState({ pressed: p });
  scheduleSim();
}

/** Canvas pointer-down on a part while running: push buttons are pressed (held). */
export function simPointerDown(hit: Hit | null): void {
  if (!useSim.getState().running || hit?.type !== 'component') return;
  const c = useEditor.getState().doc.components.find((x) => x.id === hit.id);
  if (c && modelOf(c) === 'pushbutton') press(c.id);
}

/** Canvas click (no drag) on a part while running: switches toggle. */
export function simClick(hit: Hit): void {
  if (!useSim.getState().running || hit.type !== 'component') return;
  toggleSwitch(hit.id);
}

// ───────────── Probe tool ─────────────

/** Probe tool click: a wire / pin / label → voltage probe; a part body → current probe. Click again removes. */
export function probeClick(raw: Point, hit: Hit | null, pickWorld: number): void {
  const s = useEditor.getState();
  const nl = netlistOf(s.doc, s.getSym, s.officialLibrary, s.customLibrary);
  if (!hit || hit.type === 'refimage') {
    s.showToast('Click a wire, a pin or a net label for a voltage probe, or a part for a current probe.');
    return;
  }
  if (hit.type === 'component' || hit.type === 'label') {
    const pin = netAtPoint(nl, hit.id, raw, pickWorld);
    if (pin) {
      s.commit(toggleProbe(s.doc, { kind: 'voltage', component: pin.terminal.component, pin: pin.terminal.pin }));
      return;
    }
    const c = s.doc.components.find((x) => x.id === hit.id);
    const pm = c && simBindingOf(s.getSym(c.symbolId));
    if (!c || !pm || pm.model === 'connector') {
      s.showToast('This part has no simulation model: click one of its pins to measure a voltage.');
      return;
    }
    s.commit(toggleProbe(s.doc, { kind: 'current', component: c.id }));
    return;
  }
  // A wire, net label or junction: measure its net at a terminal on it (stable identity).
  let net: number | undefined;
  if (hit.type === 'wire') net = nl.netOfWire.get(hit.id);
  else if (hit.type === 'junction') net = nl.netOfJunction.get(hit.id);
  else if (hit.type === 'text') net = nl.netOfLabel.get(hit.id);
  const t = net !== undefined ? nl.nets[net].terminals.find((x) => !s.getSym(s.doc.components.find((c) => c.id === x.component)?.symbolId ?? '').isPower) ?? nl.nets[net].terminals[0] : undefined;
  if (!t) {
    s.showToast('This wire does not reach any part: connect it, then probe it.');
    return;
  }
  s.commit(toggleProbe(s.doc, { kind: 'voltage', component: t.component, pin: t.pin }));
}
