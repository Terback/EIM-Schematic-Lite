// Web Worker: solves DC circuits off the UI thread (V2 Milestone 2). Stateless: every request
// carries the whole compiled circuit and its warm start.
import { solveDc } from '../engine/dc';
import type { SolveRequest, SolveResponse } from './protocol';

self.onmessage = (e: MessageEvent<SolveRequest>) => {
  const { id, circuit, x0, logic } = e.data;
  let res: SolveResponse;
  try {
    res = { id, sol: solveDc(circuit, { x0, logic }) };
  } catch (err) {
    res = { id, error: err instanceof Error ? err.message : String(err) };
  }
  (self as unknown as Worker).postMessage(res);
};
