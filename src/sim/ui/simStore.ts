// Simulation runtime (V2 Milestones 2–3). Session state only: running flag, latest result,
// pressed push buttons, transient waveforms and cursors. Nothing here is document data; readings
// and waveforms are never saved (D8 / D17). The analysis type and its settings are document data
// (`doc.simSetup`, undoable).
//
// While running, every document change (value edits, switch toggles, wiring, undo / redo, also
// transient drags) schedules a recompute.
//  - DC: requests are coalesced: at most one solve is in flight and only the newest document is
//    solved next. Each solve warm-starts from the last solution.
//  - Transient: a run starts shortly after the last change (TRAN_DELAY) in its own worker; a newer
//    change cancels it. A change that leaves the compiled circuit and the settings identical
//    (a probe, a label text, moving parts) keeps the finished waveforms.

import { create } from 'zustand';
import { useEditor } from '../../store/editorStore';
import type { ComponentInstance, SchematicDoc } from '../../types';
import type { PlotView } from './waveData';
import { swapSymbol, updateComponent } from '../../editor/tools/docOps';
import { BUILTIN_BY_ID } from '../../library/builtin/symbols';
import { finishDc, logicStart, warmStart, type SimResult } from '../analyze';
import { finishTran, MAX_POINTS, playbackSnapshot, pointAt, snapshotAt, tranSettings, type TranRun } from '../transient';
import { playbackLocked, usePlayback } from '../playback/lock';
import { ledWindow } from '../playback/timing';
import { tranAsync, type TranJob } from '../worker/client';
import { compileDc, simBindingOf, type Compiled } from '../models/compile';
import type { Diagnostic, Netlist } from '../netlist/types';
import { solveAsync } from '../worker/client';
import { netlistOf } from './netUi';
import { toggleProbe } from '../probes';
import { netAtPoint } from '../netlist/query';
import type { Hit } from '../../editor/geometry/hitTest';
import type { Point } from '../../types';
import { worldToLocal } from '../../editor/geometry/orientation';
import { zoolarkWave } from '../models/instruments';
import { MEASUREMENT_MODES, MEGO_DUAL_MAX_V, MEGO_MAX_V, MEGO_MIN_V, configErrors, instrumentType, resolveConfig, storedConfig, type ResolvedConfig } from '../../editor/instruments';

/** `playT`: the playback time these values belong to (Simulation Playback only). */
export type SimRun = SimResult & { nl: Netlist; compiled: Compiled; playT?: number };

interface SimState {
  running: boolean;
  result: SimRun | null;
  /** Push buttons held down (runtime only). */
  pressed: ReadonlySet<string>;
  /** Wall time of the last solve (ms), for the status chip. */
  ms: number;
  /** Analysis of the current result. */
  analysis: 'dc' | 'tran';
  /** Latest finished transient run (waveforms). */
  tran: TranRun | null;
  /** Transient run in progress: fraction done (0–1); null when idle. */
  progress: number | null;
  /** Waveform viewer cursors (s); A also selects the instant shown on the schematic (else the end). */
  cursorA: number | null;
  cursorB: number | null;
  /** EIM instruments switched off with their power button (runtime only; all on at start). */
  off: ReadonlySet<string>;
  /** Waveform viewer maximized (also opened from Zoolark's panel). */
  viewerMax: boolean;
  /** The viewer's time window and scales (published by the viewer, for exports); null when closed. */
  plotView: PlotView | null;
  /**
   * The document the current results were computed for (or, for a transient run, a document with
   * the identical circuit and settings). Differs from the editor's document while a newer
   * solve is pending: the results are then outdated.
   */
  docOf: SchematicDoc | null;
}

export const useSim = create<SimState>(() => ({ running: false, result: null, pressed: new Set(), ms: 0, analysis: 'dc', tran: null, progress: null, cursorA: null, cursorB: null, off: new Set(), viewerMax: false, plotView: null, docOf: null }));

/** Delay before a transient run starts after a change (ms): drags and typing start one run. */
export const TRAN_DELAY = 150;
let job: TranJob | null = null;
let tranTimer: ReturnType<typeof setTimeout> | null = null;
let tranKey = '';
/** Netlist and compiled circuit of the newest document with the current key (identities for the run). */
let latest: { nl: Netlist; compiled: Compiled } | null = null;
/** Newest document with the current transient key (the run in progress belongs to it). */
let pendingDoc: SchematicDoc | null = null;

function cancelTran() {
  job?.cancel();
  job = null;
  if (tranTimer) clearTimeout(tranTimer);
  tranTimer = null;
}

/**
 * Schematic values shown for a transient run: at the playback time while Simulation Playback is
 * active (LEDs averaged over the visual window), else at cursor A, else at the end.
 */
function tranSnapshot(run: TranRun): SimRun {
  const { cursorA } = useSim.getState();
  const tr = run.tran;
  const pb = usePlayback.getState();
  if (pb.mode !== 'idle' && tr && tr.points > 1) {
    const dur = tr.t[tr.points - 1] - tr.t[0];
    return { ...playbackSnapshot(run, pb.t, ledWindow(dur, pb.speed)), nl: run.nl, compiled: run.compiled, playT: pb.t };
  }
  const k = !tr ? 0 : cursorA === null ? tr.points - 1 : pointAt(tr, cursorA);
  return { ...snapshotAt(run, k), nl: run.nl, compiled: run.compiled };
}

/**
 * Set a viewer cursor (null = remove); cursor A also moves the values shown on the schematic.
 * Cursors snap to the nearest simulated time point, so the viewer readouts and the schematic show
 * the same computed values (never interpolated between points).
 */
export function setCursor(which: 'a' | 'b', t: number | null) {
  const tr = useSim.getState().tran?.tran;
  if (t !== null && tr && tr.points) {
    const k = pointAt(tr, t);
    t = k + 1 < tr.points && tr.t[k + 1] - t < t - tr.t[k] ? tr.t[k + 1] : tr.t[k];
  }
  useSim.setState(which === 'a' ? { cursorA: t } : { cursorB: t });
  const run = useSim.getState().tran;
  if (which === 'a' && run && useSim.getState().analysis === 'tran') useSim.setState({ result: tranSnapshot(run) });
}

/** Show the values of the current transient run again (playback time, cursor A or the end). */
export function showRunValues() {
  const s = useSim.getState();
  if (s.running && s.analysis === 'tran' && s.tran) useSim.setState({ result: tranSnapshot(s.tran) });
}

function recomputeTran(nl: Netlist, compiled: Compiled) {
  if (useSim.getState().analysis !== 'tran') {
    // Switching from DC: DC values must not be shown as transient ones.
    tranKey = '';
    useSim.setState({ analysis: 'tran', result: null, tran: null });
  }
  const doc = useEditor.getState().doc;
  const settings = tranSettings(doc.simSetup, compiled);
  const key = JSON.stringify([compiled.circuit, compiled.nodeKeys, settings]);
  const prev = useSim.getState();
  if (key === tranKey && (job || tranTimer || prev.tran)) {
    // Same circuit and settings: keep the waveforms (or the run in progress), refresh identities.
    latest = { nl, compiled };
    pendingDoc = doc;
    if (!job && !tranTimer) useSim.setState({ docOf: doc });
    if (!job && !tranTimer && prev.tran) {
      const run = finishTran(nl, compiled, settings, prev.tran.tran);
      useSim.setState({ tran: run, result: tranSnapshot(run) });
    }
    return;
  }
  cancelTran();
  tranKey = key;
  latest = { nl, compiled };
  pendingDoc = doc;
  if (!compiled.active) {
    const run = finishTran(nl, compiled, settings, null);
    useSim.setState({ analysis: 'tran', tran: run, progress: null, result: tranSnapshot(run), ms: 0, docOf: doc });
    return;
  }
  useSim.setState({ analysis: 'tran', progress: 0 });
  tranTimer = setTimeout(() => {
    tranTimer = null;
    if (!useSim.getState().running) return;
    const t0 = performance.now();
    const mine = tranAsync(compiled.circuit, { ...settings, maxPoints: MAX_POINTS, x0: warmStart(compiled, warm) }, (p) => {
      if (job === mine) useSim.setState({ progress: p });
    });
    job = mine;
    void mine.done.then((tr) => {
      if (job !== mine || !tr || !useSim.getState().running) return;
      job = null;
      const run = finishTran(latest?.nl ?? nl, latest?.compiled ?? compiled, settings, tr);
      const end = tr.points ? tr.t[tr.points - 1] : 0;
      const { cursorA, cursorB } = useSim.getState();
      useSim.setState({
        analysis: 'tran',
        tran: run,
        progress: null,
        ms: performance.now() - t0,
        docOf: pendingDoc,
        cursorA: cursorA !== null && cursorA <= end ? cursorA : null,
        cursorB: cursorB !== null && cursorB <= end ? cursorB : null,
      });
      useSim.setState({ result: tranSnapshot(run) });
    });
  }, TRAN_DELAY);
}

let unsubscribe: (() => void) | null = null;
let busy = false;
let dirty = false;
let warm: Map<string, number> | undefined;
/** Logic IC states of the last DC solve (V2.2.0): a counter keeps its count between presses. */
let digital: Map<string, number> | undefined;

function recompute() {
  if (!useSim.getState().running) return;
  if (busy) {
    dirty = true;
    return;
  }
  const s = useEditor.getState();
  const doc = s.doc;
  const nl = netlistOf(doc, s.getSym, s.officialLibrary, s.customLibrary);
  const compiled = compileDc(doc, s.getSym, nl, { pressed: useSim.getState().pressed, off: useSim.getState().off, analysis: doc.simSetup?.analysis === 'tran' ? 'tran' : 'dc' });
  if (doc.simSetup?.analysis === 'tran') {
    recomputeTran(nl, compiled);
    return;
  }
  if (useSim.getState().analysis === 'tran') {
    cancelTran();
    tranKey = '';
    useSim.setState({ analysis: 'dc', tran: null, progress: null, result: null });
  }
  const t0 = performance.now();
  const done = (res: SimResult) => {
    if (!useSim.getState().running || useEditor.getState().doc.simSetup?.analysis === 'tran') return;
    warm = res.warm.size ? res.warm : warm;
    if (res.ok && res.digital) digital = res.digital;
    useSim.setState({ result: { ...res, nl, compiled }, ms: performance.now() - t0, docOf: doc });
  };
  if (!compiled.active) {
    done(finishDc(nl, compiled, null));
    return;
  }
  busy = true;
  void solveAsync(compiled.circuit, warmStart(compiled, warm), logicStart(compiled, digital)).then((sol) => {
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
  useSim.setState({ running: true, result: null, pressed: new Set(), off: new Set(), analysis: 'dc', tran: null, progress: null, cursorA: null, cursorB: null, docOf: null });
  tranKey = '';
  warm = undefined;
  digital = undefined;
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
  digital = undefined;
  cancelTran();
  tranKey = '';
  useSim.setState({ running: false, result: null, pressed: new Set(), off: new Set(), analysis: 'dc', tran: null, progress: null, cursorA: null, cursorB: null, viewerMax: false, docOf: null });
  const s = useEditor.getState();
  if (s.tool.kind === 'probe') s.setTool({ kind: 'select' });
}

export const toggleSim = () => (useSim.getState().running ? stopSim() : startSim());

// ───────────── Interactive parts ─────────────

const modelOf = (c: ComponentInstance) => simBindingOf(useEditor.getState().getSym(c.symbolId), c)?.model;

/** Toggle a switch (SPST open / closed, SPDT throw, slide switch knob): an ordinary undoable document edit. */
export function toggleSwitch(id: string): boolean {
  if (playbackLocked()) return false;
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
  } else if (m === 'slide') {
    // Breadboard slide switch: the knob position (stored only when right, as Properties stores it).
    const { switchPosition: _p, ...rest } = c.config ?? {};
    config = c.config?.switchPosition === 'right' ? rest : { ...rest, switchPosition: 'right' };
  } else return false;
  if (config && !Object.keys(config).length) config = undefined;
  s.commit(updateComponent(s.doc, id, { config }));
  return true;
}

/** Set a potentiometer's wiper (0–100 %); `base` = document before a slider drag (one history step). */
export function setWiper(id: string, pct: number, transient = false) {
  if (playbackLocked()) return;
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
  if (playbackLocked()) return;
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

/**
 * Canvas click (no drag) on a part while running: switches toggle; MEGO's ON/OFF button switches
 * its output; a click on VEGO's dial selects the next measurement; a click on Zoolark's screen switches
 * between Function Generator and Oscilloscope.
 */
export function simClick(hit: Hit, at?: Point): void {
  if (!useSim.getState().running || hit.type !== 'component') return;
  if (toggleSwitch(hit.id)) return;
  const s = useEditor.getState();
  const c = s.doc.components.find((x) => x.id === hit.id);
  const sym = c && s.getSym(c.symbolId);
  const m = sym && simBindingOf(sym, c)?.model;
  if (!c || !sym || !at) return;
  const local = worldToLocal(at, c);
  if (m === 'mego') {
    if (Math.hypot(local.x - MEGO_BUTTON.x, local.y - MEGO_BUTTON.y) <= MEGO_BUTTON.r) togglePower(c.id);
  } else if (m === 'vego' || m === 'zoolark') {
    const d = sym.instrument?.display;
    const inDisplay = d && local.x >= d.x && local.x <= d.x + d.w && local.y >= d.y && local.y <= d.y + d.h;
    if (m === 'zoolark' && inDisplay) {
      const cfg = resolveConfig(c.config, sym);
      setInstrument(c.id, { instrumentMode: cfg.instrumentMode === 'oscilloscope' ? 'function-generator' : 'oscilloscope' });
    } else if (m === 'vego' && Math.hypot(local.x - VEGO_DIAL.x, local.y - VEGO_DIAL.y) <= VEGO_DIAL.r) {
      const cfg = resolveConfig(c.config, sym);
      const i = MEASUREMENT_MODES.indexOf(cfg.measurementMode);
      setInstrument(c.id, { measurementMode: MEASUREMENT_MODES[(i + 1) % MEASUREMENT_MODES.length] });
    }
  }
}

// ───────────── EIM instruments (Milestone 5) ─────────────

/** MEGO's ON/OFF button in symbol-local coordinates (from the official artwork). */
export const MEGO_BUTTON = { x: -99.6, y: 41.36, r: 14 };

/** VEGO's selector dial in symbol-local coordinates (from the official artwork). */
export const VEGO_DIAL = { x: -0.7, y: 4, r: 37 };

/** Switch an instrument's power (runtime only, like pressing MEGO's button). */
export function togglePower(id: string) {
  if (playbackLocked()) return;
  const off = new Set(useSim.getState().off);
  if (off.has(id)) off.delete(id);
  else off.add(id);
  useSim.setState({ off });
  scheduleSim();
}

/**
 * Change an instrument's settings (voltage, mode, waveform …): an ordinary undoable document edit,
 * stored as the Properties dialog stores it. Returns an error message for invalid settings (never
 * applied or clamped).
 */
export function setInstrument(id: string, patch: Partial<ResolvedConfig>, transient = false): string | null {
  const s = useEditor.getState();
  const c = s.doc.components.find((x) => x.id === id);
  const sym = c && s.getSym(c.symbolId);
  const type = instrumentType(sym);
  if (!c || !sym || !type) return 'Not an instrument.';
  if (playbackLocked()) return 'Stop the playback to change settings.';
  const prev = resolveConfig(c.config, sym);
  const next = { ...prev, ...patch };
  const errors = configErrors(type, next, prev);
  if (errors.length) return errors[0];
  const config = storedConfig(type, next);
  // While simulating, Zoolark's generator settings must be inside its official ranges.
  if (type === 'zoolark') {
    const w = zoolarkWave({ ...c, config });
    if (!w.ok) return w.errors[0].replace(/^./, (ch) => ch.toUpperCase());
  }
  const doc = updateComponent(s.doc, id, { config });
  if (transient) s.setDocTransient(doc);
  else s.commit(doc);
  return null;
}

/** Step MEGO's output voltage (one decimal), within 3–24 V. */
export function stepMego(id: string, dv: number): string | null {
  const s = useEditor.getState();
  const c = s.doc.components.find((x) => x.id === id);
  if (!c) return null;
  const v = resolveConfig(c.config).outputVoltage;
  const next = Math.round((Math.min(MEGO_MAX_V, Math.max(MEGO_MIN_V, v + dv))) * 10) / 10;
  return next === v ? null : setInstrument(id, { outputVoltage: next });
}

/** Step one of MEGO Dual's outputs by dv volts (kept inside 0…+12 V / −12…0 V). */
export function stepDual(id: string, side: 'positive' | 'negative', dv: number): string | null {
  const s = useEditor.getState();
  const c = s.doc.components.find((x) => x.id === id);
  if (!c) return null;
  const key = side === 'positive' ? 'positiveVoltage' : 'negativeVoltage';
  const v = resolveConfig(c.config)[key];
  const [lo, hi] = side === 'positive' ? [0, MEGO_DUAL_MAX_V] : [-MEGO_DUAL_MAX_V, 0];
  if (!Number.isFinite(v)) return null;
  const next = Math.round(Math.min(hi, Math.max(lo, v + dv)) * 10) / 10 || 0;
  return next === v ? null : setInstrument(id, { [key]: next });
}

/** Open or close the maximized waveform viewer. */
export const setViewerMax = (viewerMax: boolean) => useSim.setState({ viewerMax });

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
    const pm = c && simBindingOf(s.getSym(c.symbolId), c);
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

// ───────────── Offered repairs ─────────────

/**
 * Apply a repair a diagnostic offers (only on the user's click): restore the built-in symbol for
 * unchanged copies that lost their model. One undoable step; pins are identical, so no wire moves.
 */
export function applyFix(fix: NonNullable<Diagnostic['fix']>): void {
  const s = useEditor.getState();
  const sym = BUILTIN_BY_ID[fix.symbol];
  if (fix.kind !== 'restore-builtin' || !sym) return;
  const ids = fix.components.filter((id) => s.doc.components.some((c) => c.id === id));
  if (!ids.length) return;
  s.commit(swapSymbol(s.doc, ids, sym, s.getSym));
  s.showToast(`Restored ${sym.name}`);
}
