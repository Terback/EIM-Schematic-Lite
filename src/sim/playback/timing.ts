// Simulation Playback timing (V2, pure). Playback replays a finished transient run: it never
// solves anything. Time maps from wall-clock seconds to simulated seconds at a base rate chosen
// from the run's duration, times the user's speed.

/** A run plays in at least this many wall seconds at 1× (shorter runs are slowed down). */
export const MIN_PLAY_SECONDS = 5;
/**
 * Visual averaging window (wall seconds). An LED whose on / off pattern repeats faster than about
 * 12 times a second on screen is shown at its average brightness over this window, as the eye sees
 * it, instead of a flicker that the frame rate would alias into a misleading pattern.
 */
export const LED_WINDOW_S = 1 / 12;

/** Simulated seconds per wall second at speed 1. Real time when the run is long enough. */
export function baseRate(duration: number): number {
  return duration > 0 ? Math.min(1, duration / MIN_PLAY_SECONDS) : 1;
}

/** Simulated seconds per wall second. */
export function playRate(duration: number, speed: number): number {
  return baseRate(duration) * speed;
}

/** Simulated averaging window for LEDs at this rate (s). */
export function ledWindow(duration: number, speed: number): number {
  return playRate(duration, speed) * LED_WINDOW_S;
}

/**
 * Advance the playback time by a wall-clock step. Without loop, playback ends at `end`; with loop
 * it wraps to `start` (the same finite run replayed: never extrapolated).
 */
export function advance(t: number, wallDt: number, o: { start: number; end: number; rate: number; loop: boolean }): { t: number; ended: boolean } {
  const span = o.end - o.start;
  if (!(span > 0)) return { t: o.end, ended: true };
  // A long pause (tab hidden, debugger) must not jump: at most a quarter second of wall time.
  const next = t + Math.min(Math.max(0, wallDt), 0.25) * o.rate;
  if (next < o.end) return { t: next, ended: false };
  if (!o.loop) return { t: o.end, ended: true };
  return { t: o.start + ((next - o.start) % span), ended: false };
}

/** How the speed relates to real time, for the bar's tooltip ("1× = real time", "1× = 1/200 real time"). */
export function rateLabel(duration: number, speed: number): string {
  const r = playRate(duration, speed);
  if (Math.abs(r - 1) < 1e-9) return 'real time';
  if (r > 1) return `${fmt(r)}× real time`;
  return `1/${fmt(1 / r)} of real time`;
}

function fmt(x: number): string {
  if (x >= 100) return String(Math.round(x));
  if (x >= 10) return x.toFixed(0);
  return String(Math.round(x * 10) / 10);
}
