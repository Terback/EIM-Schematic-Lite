// Messages between the editor and the solver workers (V2 Milestones 2–3). Plain data only.
import type { DcCircuit, DcSolution } from '../engine/dc';
import type { TranOptions, TranResult } from '../engine/tran';

export interface SolveRequest {
  id: number;
  circuit: DcCircuit;
  x0?: Float64Array;
  /** Logic states to start from (interactive DC: the previous solve's), per element. */
  logic?: Int32Array;
}

export type SolveResponse = { id: number; sol: DcSolution; error?: undefined } | { id: number; error: string; sol?: undefined };

export interface TranRequest {
  id: number;
  circuit: DcCircuit;
  opts: Omit<TranOptions, 'onProgress'>;
}

export type TranResponse =
  | { id: number; progress: number; res?: undefined; error?: undefined }
  | { id: number; res: TranResult; progress?: undefined; error?: undefined }
  | { id: number; error: string; progress?: undefined; res?: undefined };
