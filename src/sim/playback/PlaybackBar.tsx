// Simulation Playback controls (V2), a compact bar in the Waveforms panel. Editor UI only: never
// in renderScene, the document, history, autosave or exports. Nothing starts by itself.

import { useSim } from '../ui/simStore';
import { useEditor } from '../../store/editorStore';
import { fmtT } from '../ui/plot';
import { PLAYBACK_SPEEDS, usePlayback, type PlaybackSpeed } from './lock';
import { playBlocker, restart, runSpan, seek, setLoop, setSpeed, stop, togglePlay } from './playback';
import { rateLabel } from './timing';

const btn = 'rounded px-1.5 py-0.5 leading-none text-slate-600 hover:bg-slate-100 disabled:cursor-default disabled:text-slate-300 disabled:hover:bg-transparent';

/** Re-evaluate the blocker whenever the run or the document changes. */
function useBlocker(): string | null {
  useSim((s) => s.tran);
  useSim((s) => s.progress);
  useSim((s) => s.docOf);
  useSim((s) => s.running);
  useEditor((s) => s.doc);
  return playBlocker();
}

export function PlaybackBar() {
  const mode = usePlayback((s) => s.mode);
  const t = usePlayback((s) => s.t);
  const speed = usePlayback((s) => s.speed);
  const loop = usePlayback((s) => s.loop);
  const suspended = usePlayback((s) => s.suspended);
  const blocker = useBlocker();
  const span = runSpan();
  const disabled = blocker !== null || !span;
  const duration = span ? span.end - span.start : 0;
  const active = mode !== 'idle';
  // The timeline shows the playhead only during playback (else the start, or the end once finished).
  const shownT = span ? Math.min(span.end, Math.max(span.start, t)) : 0;

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-slate-100 px-3 py-1" data-testid="playback-bar" data-mode={mode} data-disabled={disabled ? 'true' : 'false'} title={blocker ?? undefined}>
      <span className="text-slate-500">Playback</span>
      <button className={btn} disabled={disabled} onClick={togglePlay} title={mode === 'playing' ? 'Pause (Space)' : 'Play the computed run (Space)'} aria-label={mode === 'playing' ? 'Pause' : 'Play'} data-testid="playback-play">
        {mode === 'playing' ? '❚❚' : '▶'}
      </button>
      <button className={btn} disabled={!active} onClick={stop} title="Stop and restore editing (Esc)" aria-label="Stop" data-testid="playback-stop">
        ■
      </button>
      <button className={btn} disabled={disabled} onClick={restart} title="Back to the start" aria-label="Restart" data-testid="playback-restart">
        ⏮
      </button>
      <button
        className={`${btn} ${loop ? 'bg-slate-200 text-slate-800' : ''}`}
        disabled={disabled}
        onClick={() => setLoop(!loop)}
        aria-pressed={loop}
        title={loop ? 'Loop on: the same finite run is replayed from the start' : 'Loop off: playback stops at the end of the run'}
        data-testid="playback-loop"
      >
        ⟲
      </button>
      <select
        className="rounded border border-slate-300 bg-white px-1 py-0.5 text-[11.5px] disabled:text-slate-300"
        value={speed}
        disabled={disabled}
        onChange={(e) => setSpeed(Number(e.target.value) as PlaybackSpeed)}
        title={span ? `At this speed: ${rateLabel(duration, speed)}` : undefined}
        data-testid="playback-speed"
      >
        {PLAYBACK_SPEEDS.map((s) => (
          <option key={s} value={s}>
            {s}×
          </option>
        ))}
      </select>
      <input
        type="range"
        className="h-1 min-w-[120px] flex-1 accent-slate-700 disabled:opacity-40"
        min={span?.start ?? 0}
        max={span?.end ?? 1}
        step={duration > 0 ? duration / 1000 : 1}
        value={shownT}
        disabled={disabled}
        onChange={(e) => seek(Number(e.target.value))}
        aria-label="Playback time"
        data-testid="playback-timeline"
      />
      <span className="font-mono tabular-nums text-slate-700" data-testid="playback-time" data-t={shownT}>
        {fmtT(shownT, 3)} / {fmtT(span?.end ?? 0, 3)}
      </span>
      {active && (
        <span className="text-[11px] text-amber-700" data-testid="playback-locked">
          {suspended ? 'Paused while the tab is hidden · ' : ''}Editing locked{loop ? ' · loop replays the same finite run' : ''}
        </span>
      )}
      {!active && blocker && span && <span className="text-[11px] text-slate-400" data-testid="playback-blocker">{blocker}</span>}
    </div>
  );
}

/** The playback time in the waveform plot: one shared timeline with the schematic. */
export function Playhead({ x, top, height, t0, t1 }: { x: (t: number) => number; top: number; height: number; t0: number; t1: number }) {
  const mode = usePlayback((s) => s.mode);
  const t = usePlayback((s) => s.t);
  if (mode === 'idle' || t < t0 || t > t1) return null;
  const px = x(t);
  return (
    <g data-testid="wave-playhead" data-t={t} pointerEvents="none">
      <line x1={px} x2={px} y1={top} y2={top + height} stroke="#d97706" strokeWidth={1.5} />
      <path d={`M${px - 5} ${top} h10 l-5 6 z`} fill="#d97706" />
    </g>
  );
}
