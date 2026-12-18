// Waveform viewer geometry (V2 Milestone 3). Pure: scales, ticks, decimation, interpolation.

/** Divisions of the plot grid, as on an oscilloscope. */
export const DIV_X = 10;
export const DIV_Y = 8;

/** 1-2-5 sequence from 1e-12 to 1e6. */
export const STEPS_125: number[] = (() => {
  const out: number[] = [];
  for (let e = -12; e <= 6; e++) for (const m of [1, 2, 5]) out.push(+(m * 10 ** e).toPrecision(3));
  return out;
})();

/** Smallest 1-2-5 step ≥ x (the largest step for anything above it). */
export function step125(x: number): number {
  if (!(x > 0)) return STEPS_125[0];
  return STEPS_125.find((s) => s >= x * (1 - 1e-9)) ?? STEPS_125[STEPS_125.length - 1];
}

export interface YScale {
  /** Units per division. */
  div: number;
  /** Value at the vertical centre of the plot. */
  center: number;
}

/** Automatic vertical scale showing [min, max] with a margin, centred on a half division. */
export function autoY(min: number, max: number, perDiv?: number): YScale {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { div: 1, center: 0 };
  const span = max - min;
  const mag = Math.max(Math.abs(min), Math.abs(max));
  const div = perDiv ?? step125(Math.max(span * 1.1, mag * 1e-3, 1e-12) / DIV_Y);
  const center = Math.round((max + min) / 2 / (div / 2)) * (div / 2);
  return { div, center };
}

/** Linear interpolation of y at time `at` (NaN outside the data). */
export function valueAt(t: Float64Array, y: Float64Array, at: number): number {
  const n = t.length;
  if (!n || at < t[0] || at > t[n - 1]) return NaN;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (t[mid] <= at) lo = mid;
    else hi = mid;
  }
  if (t[hi] === t[lo]) return y[hi];
  return y[lo] + ((y[hi] - y[lo]) * (at - t[lo])) / (t[hi] - t[lo]);
}

/**
 * SVG path of y(t) for the time window [t0, t1] drawn into `width` px: at most two points per
 * pixel column (min and max, in time order), so 200 000 points still draw quickly and every peak
 * stays visible. `yPx` maps a value to a pixel row.
 */
export function tracePath(t: Float64Array, y: Float64Array, t0: number, t1: number, width: number, yPx: (v: number) => number): string {
  const n = t.length;
  if (n === 0 || t1 <= t0 || width <= 0) return '';
  const xPx = (x: number) => ((x - t0) / (t1 - t0)) * width;
  // First point at or before t0 and last at or after t1 (lines run to the plot edge).
  let a = 0;
  while (a < n - 1 && t[a + 1] <= t0) a++;
  let b = n - 1;
  while (b > 0 && t[b - 1] >= t1) b--;
  const parts: string[] = [];
  let pen = false;
  const put = (x: number, v: number) => {
    if (!Number.isFinite(v)) {
      pen = false;
      return;
    }
    parts.push(`${pen ? 'L' : 'M'}${x.toFixed(1)} ${yPx(v).toFixed(1)}`);
    pen = true;
  };
  if (b - a + 1 <= width * 2) {
    for (let k = a; k <= b; k++) put(xPx(t[k]), y[k]);
    return parts.join('');
  }
  let col = -1;
  let mn = 0;
  let mx = 0;
  let kmn = 0;
  let kmx = 0;
  const flush = () => {
    if (col < 0) return;
    if (kmn <= kmx) {
      put(xPx(t[kmn]), mn);
      if (kmx !== kmn) put(xPx(t[kmx]), mx);
    } else {
      put(xPx(t[kmx]), mx);
      put(xPx(t[kmn]), mn);
    }
  };
  for (let k = a; k <= b; k++) {
    const c = Math.floor(xPx(t[k]));
    const v = y[k];
    if (c !== col) {
      flush();
      col = c;
      mn = mx = v;
      kmn = kmx = k;
    } else if (Number.isFinite(v)) {
      if (!(v >= mn)) {
        mn = v;
        kmn = k;
      }
      if (!(v <= mx)) {
        mx = v;
        kmx = k;
      }
    }
  }
  flush();
  return parts.join('');
}

/** Short time text for axes and readouts, e.g. "2.5 ms", "−100 µs". */
export function fmtT(t: number, digits = 4): string {
  if (!Number.isFinite(t)) return '—';
  const a = Math.abs(t);
  if (a === 0) return '0 s';
  const [sc, u] = a >= 1 ? [1, 's'] : a >= 1e-3 * 0.9999 ? [1e3, 'ms'] : a >= 1e-6 * 0.9999 ? [1e6, 'µs'] : a >= 1e-9 * 0.9999 ? [1e9, 'ns'] : [1e12, 'ps'];
  return `${+(t * sc).toPrecision(digits)} ${u}`.replace('-', '−');
}
