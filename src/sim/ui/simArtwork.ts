// Simulation-state artwork (V2). Pure. While a simulation runs, the editor draws interactive parts
// in their current state: a closed SPST switch, an SPDT thrown to pin 3, a pressed push button.
// Only the editor passes these to `renderScene` (`SceneOptions.simBody`); Design Mode and every
// export draw the symbol definitions unchanged.

import type { ComponentInstance, SymbolDef } from '../../types';
import { BUILTIN_BY_ID, SIM_STATE_BODIES } from '../../library/builtin/symbols';
import type { SimLive } from '../../editor/renderer/scene';
import { componentConfig } from '../../editor/instruments';
import type { SimResult } from '../analyze';
import type { TranRun } from '../transient';
import { readingText } from '../instrumentReadings';
import { dualChannelKey, zoolarkWave } from '../models/instruments';
import { megoDualDisplay } from '../../editor/renderer/instrumentRender';
import { scopeNoData, scopeView, scopeScreen, type ScopeView } from './scopeScreen';
import { seg7Segments } from '../../library/builtin/seg7';
import { orientTransform } from '../../editor/geometry/orientation';

/**
 * Lit segments of a seven-segment display (V2.2.0) at their simulated brightness (0 … 1), drawn
 * over the symbol in its own coordinates; null when nothing is lit or the symbol has no segment
 * geometry. Editor overlay and results export only (never the document or a clean export).
 */
export function segmentGlowSvg(c: ComponentInstance, sym: SymbolDef, segments: Record<string, number> | undefined): string | null {
  const geo = seg7Segments(sym.id);
  if (!geo || !segments) return null;
  const lit = Object.entries(segments).filter(([sg, b]) => b > 0.002 && geo[sg]);
  if (!lit.length) return null;
  const paths = lit.map(([sg, b]) => `<path d="${geo[sg]}" fill="#ff2a2a" fill-opacity="${(0.3 + 0.7 * b).toFixed(3)}" stroke="#ff6a5a" stroke-opacity="${(0.5 * b).toFixed(3)}" stroke-width="1.2" data-segment="${sg}"/>`).join('');
  return `<g transform="${orientTransform(c)}" data-sim="segment-glow">${paths}</g>`;
}

/**
 * Replacement body for an instance in its simulated state, or null to draw the definition (the
 * default state). Only for the built-in switch symbols with their built-in artwork: an embedded
 * or edited definition with other artwork keeps its own drawing.
 */
export function simBody(c: ComponentInstance, sym: SymbolDef, pressed: ReadonlySet<string>): string | null {
  const builtin = BUILTIN_BY_ID[sym.id];
  if (!builtin || builtin.body !== sym.body) return null;
  switch (sym.id) {
    case 'switch_spst':
      return c.config?.switchClosed ? SIM_STATE_BODIES.spstClosed : null;
    case 'switch_spdt':
      return c.config?.switchThrow === '3' ? SIM_STATE_BODIES.spdtThrow3 : null;
    case 'pushbutton':
      return pressed.has(c.id) ? SIM_STATE_BODIES.buttonPressed : null;
    default:
      return null;
  }
}

// ───────────── Instruments (Milestone 5) ─────────────

/** VEGO display text that the LCD shows as OL (more digits than it has). */
const OVER: Record<string, string> = { 'Ω': '99999000000' };

/**
 * Live instrument content while simulating (`SceneOptions.simLive`): MEGO's display goes dark
 * when it is switched off; VEGO shows its simulated reading (auto-ranged by the LCD, OL beyond the
 * range, idle dashes when there is none); Zoolark in Oscilloscope mode shows the simulated CH1 /
 * CH2 waveforms. Null = the instrument's own display.
 */
export function simLive(c: ComponentInstance, sym: SymbolDef, res: SimResult | null, run: TranRun | null, off: ReadonlySet<string>, playT?: number | null): SimLive | null {
  const type = sym.instrument?.type;
  if (type === 'mego') return off.has(c.id) ? { display: '' } : null;
  if (type === 'mego-dual' && sym.instrument) {
    const shown = { positive: !off.has(dualChannelKey(c.id, 'pos')), negative: !off.has(dualChannelKey(c.id, 'neg')) };
    return shown.positive && shown.negative ? null : { display: megoDualDisplay(c, sym.instrument.display, shown) };
  }
  if (type === 'vego') {
    const r = res?.parts.get(c.id)?.inst?.vego;
    if (!r || r.value === null) return { config: { showReading: false } };
    const text = r.value === 'OL' ? (OVER[r.mode] ?? '99999') : readingText(r.value);
    return { config: { showReading: true, displayReading: text } };
  }
  if (type === 'zoolark' && componentConfig(c).instrumentMode === 'oscilloscope' && sym.instrument) {
    const view = cachedView(c, res, run, playT ?? undefined);
    if (view) return { extra: scopeScreen(sym.instrument.display, view, c.mirror) };
    // Never the artwork's illustrative waveform while simulating: say why there is nothing.
    const reason = run && !run.ok ? 'simulation failed' : !res && !run ? 'no simulation result' : 'not simulated';
    return { extra: scopeNoData(sym.instrument.display, reason, c.mirror) };
  }
  return null;
}

const views = new WeakMap<object, Map<string, ScopeView | null>>();

function cachedView(c: ComponentInstance, res: SimResult | null, run: TranRun | null, until?: number): ScopeView | null {
  const key = run ?? res;
  if (!key) return null;
  let m = views.get(key);
  if (!m) views.set(key, (m = new Map()));
  // The generator's frequency sets the time base when WAV drives the circuit.
  const w = res?.parts.get(c.id)?.inst?.zoolark?.wav !== undefined ? zoolarkWave(c) : null;
  const period = w?.ok && w.wave.frequency ? 1 / w.wave.frequency : undefined;
  const k = `${c.id}|${period ?? ''}|${until ?? ''}`;
  // Playback asks for a new instant every frame: keep the cache small.
  if (m.size > 32) m.clear();
  if (!m.has(k)) m.set(k, scopeView(c.id, res, run, period, until));
  return m.get(k)!;
}
