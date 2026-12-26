// Solver client (V2 Milestone 2): runs `solveDc` in a Web Worker, or in-process where workers are
// unavailable (tests, very old browsers). One request at a time; callers coalesce (simStore).
import { solveDc, type DcCircuit, type DcSolution } from '../engine/dc';
import { solveTran, type TranOptions, type TranResult } from '../engine/tran';
import type { SolveRequest, SolveResponse, TranRequest, TranResponse } from './protocol';

let worker: Worker | null | undefined;
let nextId = 1;
const waiting = new Map<number, (r: SolveResponse) => void>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    if (typeof Worker === 'undefined') throw new Error('no workers');
    worker = new Worker(new URL('./dcWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<SolveResponse>) => {
      waiting.get(e.data.id)?.(e.data);
      waiting.delete(e.data.id);
    };
    worker.onerror = () => {
      // Fall back to the main thread for this and later requests.
      worker?.terminate();
      worker = null;
      for (const [id, done] of waiting) done({ id, sol: undefined, error: 'worker failed' });
      waiting.clear();
    };
  } catch {
    worker = null;
  }
  return worker;
}

/** Solve a circuit; resolves with the solution (never rejects). */
export function solveAsync(circuit: DcCircuit, x0?: Float64Array, logic?: Int32Array): Promise<DcSolution> {
  const w = getWorker();
  if (!w) return Promise.resolve(solveDc(circuit, { x0, logic }));
  const id = nextId++;
  return new Promise((resolve) => {
    waiting.set(id, (r) => resolve(r.sol ?? solveDc(circuit, { x0, logic })));
    const req: SolveRequest = { id, circuit, x0, logic };
    w.postMessage(req);
  });
}

// ───────────── Transient (V2 Milestone 3) ─────────────

export interface TranJob {
  /** Resolves with the result, or null when cancelled. Never rejects. */
  done: Promise<TranResult | null>;
  cancel: () => void;
}

/**
 * Run a transient analysis in its own worker (in-process where workers are unavailable). Cancel
 * terminates the worker, so an abandoned long run stops at once; the next run starts a new one.
 */
export function tranAsync(circuit: DcCircuit, opts: Omit<TranOptions, 'onProgress'>, onProgress?: (fraction: number) => void): TranJob {
  let w: Worker | null = null;
  try {
    if (typeof Worker !== 'undefined') w = new Worker(new URL('./tranWorker.ts', import.meta.url), { type: 'module' });
  } catch {
    w = null;
  }
  if (!w) {
    let cancelled = false;
    const done = Promise.resolve().then(() => (cancelled ? null : solveTran(circuit, opts)));
    return { done: done.then((r) => (cancelled ? null : r)), cancel: () => (cancelled = true) };
  }
  const worker = w;
  let settle: (r: TranResult | null) => void = () => {};
  const done = new Promise<TranResult | null>((resolve) => (settle = resolve));
  const finish = (r: TranResult | null) => {
    worker.terminate();
    settle(r);
  };
  worker.onmessage = (e: MessageEvent<TranResponse>) => {
    const m = e.data;
    if (m.progress !== undefined) onProgress?.(m.progress);
    else if (m.res) finish(m.res);
    else finish(solveTran(circuit, opts)); // the worker threw: report from the main thread instead
  };
  worker.onerror = () => finish(solveTran(circuit, opts));
  const req: TranRequest = { id: 1, circuit, opts };
  worker.postMessage(req);
  return { done, cancel: () => finish(null) };
}
