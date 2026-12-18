// Web Worker: transient analysis off the UI thread (V2 Milestone 3). One run per request; the
// client cancels a run by terminating this worker (a long run never blocks the editor).
import { solveTran } from '../engine/tran';
import type { TranRequest, TranResponse } from './protocol';

self.onmessage = (e: MessageEvent<TranRequest>) => {
  const { id, circuit, opts } = e.data;
  const post = (m: TranResponse, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);
  try {
    const res = solveTran(circuit, { ...opts, onProgress: (fraction) => post({ id, progress: fraction }) });
    post({ id, res }, [res.t.buffer, res.v.buffer, res.i.buffer]);
  } catch (err) {
    post({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
