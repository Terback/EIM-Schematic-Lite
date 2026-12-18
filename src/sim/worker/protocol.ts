// Messages between the editor and the DC solver worker (V2 Milestone 2). Plain data only.
import type { DcCircuit, DcSolution } from '../engine/dc';

export interface SolveRequest {
  id: number;
  circuit: DcCircuit;
  x0?: Float64Array;
}

export type SolveResponse = { id: number; sol: DcSolution; error?: undefined } | { id: number; error: string; sol?: undefined };
