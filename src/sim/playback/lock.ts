// Simulation Playback state (V2): session only, never document data. Kept free of imports so the
// editor store, the embed guards and the canvas can ask "is playback active?" without cycles.
//
// Playback replays a FINISHED transient run: it never solves, never recalculates per frame and
// never changes the document. While it is playing or paused the drawing is locked (see
// `playbackAllows`); stopping, or reaching the end without Loop, restores editing.
import { create } from 'zustand';

export type PlaybackMode = 'idle' | 'playing' | 'paused';
export const PLAYBACK_SPEEDS = [0.1, 0.5, 1, 2] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

export interface PlaybackState {
  mode: PlaybackMode;
  /** Playback time (s, simulation time). */
  t: number;
  speed: PlaybackSpeed;
  /** Off by default: playback stops at the end of the run. */
  loop: boolean;
  /** Paused because the browser tab is hidden (resumes when visible). */
  suspended: boolean;
}

export const usePlayback = create<PlaybackState>(() => ({ mode: 'idle', t: 0, speed: 1, loop: false, suspended: false }));

/** Playing or paused: the drawing and the circuit controls are locked. */
export const playbackLocked = () => usePlayback.getState().mode !== 'idle';

/**
 * Commit guard while playback is active: only display preferences of probes (trace visibility
 * `Probe.hidden`, tag position `Probe.tagOffset`) may change; every electrical or drawing edit is refused.
 */
export function playbackAllows<T extends { probes?: { hidden?: boolean; tagOffset?: unknown }[] }>(next: T, prev: T): boolean {
  if (!playbackLocked() || next === prev) return true;
  const strip = (d: T) => JSON.stringify({ ...d, probes: (d.probes ?? []).map(({ hidden: _h, tagOffset: _o, ...p }) => p) });
  return strip(next) === strip(prev);
}
