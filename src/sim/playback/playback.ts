// Simulation Playback engine (V2). Replays the computed points of a FINISHED transient run on the
// schematic, the instruments and the waveform viewer: no solving, no per-frame recalculation.
// Started only by the user (no autoplay). requestAnimationFrame drives it; a hidden tab suspends
// it. Playback is offered only for a complete, successful and current run (`canPlay`).

import { useEditor } from '../../store/editorStore';
import { showRunValues, useSim } from '../ui/simStore';
import { PLAYBACK_SPEEDS, playbackAllows, usePlayback, type PlaybackSpeed } from './lock';
import { advance, playRate } from './timing';

/** Most schematic refreshes per second (each one rebuilds the scene). */
const SHOW_INTERVAL_MS = 1000 / 30;

/** Time span of the current run, or null when there is nothing to replay. */
export function runSpan(): { start: number; end: number } | null {
  const tr = useSim.getState().tran?.tran;
  if (!tr || tr.points < 2) return null;
  return { start: tr.t[0], end: tr.t[tr.points - 1] };
}

/**
 * Why playback is unavailable, or null when it can start: only a complete, successful transient
 * run whose circuit is the one on the canvas (never an outdated or failed result).
 */
export function playBlocker(): string | null {
  const s = useSim.getState();
  if (!s.running) return 'Run the simulation first.';
  if (s.analysis !== 'tran') return 'Playback replays a transient run: set the analysis to Transient.';
  if (s.progress !== null) return 'The run is still being computed.';
  if (!s.tran || !s.tran.ok || !s.tran.tran) return 'There is no successful run to replay.';
  if (s.tran.tran.points < 2) return 'The run has too few points to replay.';
  if (s.docOf !== useEditor.getState().doc) return 'The results are outdated.';
  return null;
}

export const canPlay = () => playBlocker() === null;

let raf = 0;
let last = 0;
let lastShow = 0;

function cancelFrame() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}

function show() {
  lastShow = performance.now();
  showRunValues();
}

function frame(now: number) {
  raf = 0;
  const pb = usePlayback.getState();
  const span = runSpan();
  if (pb.mode !== 'playing' || !span) return;
  const step = advance(pb.t, (now - last) / 1000, { ...span, rate: playRate(span.end - span.start, pb.speed), loop: pb.loop });
  last = now;
  if (step.ended) {
    // Reached the end without Loop: editing is restored; the schematic keeps the final values.
    usePlayback.setState({ mode: 'idle', t: span.end, suspended: false });
    showRunValues();
    return;
  }
  usePlayback.setState({ t: step.t });
  if (now - lastShow >= SHOW_INTERVAL_MS) show();
  raf = requestAnimationFrame(frame);
}

function startFrames() {
  cancelFrame();
  if (typeof document !== 'undefined' && document.hidden) {
    usePlayback.setState({ suspended: true });
    return;
  }
  last = performance.now();
  raf = requestAnimationFrame(frame);
}

/** Play from the current time (from the start when stopped or at the end). */
export function play() {
  const span = runSpan();
  if (!span || !canPlay()) return;
  const pb = usePlayback.getState();
  const t = pb.mode === 'idle' || pb.t >= span.end || pb.t < span.start ? span.start : pb.t;
  usePlayback.setState({ mode: 'playing', t, suspended: false });
  show();
  startFrames();
}

/** Pause: the drawing stays locked and every display holds the paused instant. */
export function pause() {
  if (usePlayback.getState().mode !== 'playing') return;
  cancelFrame();
  usePlayback.setState({ mode: 'paused', suspended: false });
  show();
}

export const togglePlay = () => (usePlayback.getState().mode === 'playing' ? pause() : play());

/** Stop: back to the run's normal view (cursor A, else the end) and editing is restored. */
export function stop() {
  cancelFrame();
  const span = runSpan();
  const was = usePlayback.getState().mode;
  usePlayback.setState({ mode: 'idle', t: span?.start ?? 0, suspended: false });
  if (was !== 'idle') showRunValues();
}

/** Back to the start; keeps playing when playing. */
export function restart() {
  const span = runSpan();
  if (!span || !canPlay()) return;
  const mode = usePlayback.getState().mode;
  usePlayback.setState({ t: span.start, mode: mode === 'idle' ? 'paused' : mode });
  if (mode === 'playing') last = performance.now();
  show();
}

/** Move the playhead (timeline scrubbing). A stopped playback enters Pause at that time. */
export function seek(t: number) {
  const span = runSpan();
  if (!span || !canPlay()) return;
  const tt = Math.min(span.end, Math.max(span.start, t));
  const mode = usePlayback.getState().mode;
  usePlayback.setState({ t: tt, mode: mode === 'idle' ? 'paused' : mode });
  if (mode === 'playing') last = performance.now();
  show();
}

export function setSpeed(speed: PlaybackSpeed) {
  if (!PLAYBACK_SPEEDS.includes(speed)) return;
  usePlayback.setState({ speed });
  if (usePlayback.getState().mode !== 'idle') show();
}

export const setLoop = (loop: boolean) => usePlayback.setState({ loop });

// ───────────── Invalidation ─────────────

// Any loss of the replayed run ends playback: simulation stopped, a new run started, the analysis
// changed, or another document was loaded.
useSim.subscribe((s, prev) => {
  if (usePlayback.getState().mode === 'idle') return;
  if (!s.running || s.analysis !== 'tran' || s.progress !== null || s.tran?.tran !== prev.tran?.tran) stop();
});

useEditor.subscribe((s, prev) => {
  if (usePlayback.getState().mode === 'idle' || s.doc === prev.doc) return;
  if (!playbackAllows(s.doc, prev.doc)) stop();
});

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    const pb = usePlayback.getState();
    if (pb.mode !== 'playing') return;
    if (document.hidden) {
      cancelFrame();
      usePlayback.setState({ suspended: true });
    } else {
      usePlayback.setState({ suspended: false });
      startFrames();
    }
  });
}
