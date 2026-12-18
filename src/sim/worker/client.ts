// Solver client (V2 Milestone 2): runs `solveDc` in a Web Worker, or in-process where workers are
// unavailable (tests, very old browsers). One request at a time; callers coalesce (simStore).
import { solveDc, type DcCircuit, type DcSolution } from '../engine/dc';
import type { SolveRequest, SolveResponse } from './protocol';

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
export function solveAsync(circuit: DcCircuit, x0?: Float64Array): Promise<DcSolution> {
  const w = getWorker();
  if (!w) return Promise.resolve(solveDc(circuit, { x0 }));
  const id = nextId++;
  return new Promise((resolve) => {
    waiting.set(id, (r) => resolve(r.sol ?? solveDc(circuit, { x0 })));
    const req: SolveRequest = { id, circuit, x0 };
    w.postMessage(req);
  });
}
