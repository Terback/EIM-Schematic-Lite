// Status bar: simulation mode indicator (V2). Session only.
import { useSim } from './simStore';

export function SimChip() {
  const running = useSim((s) => s.running);
  const res = useSim((s) => s.result);
  const analysis = useSim((s) => s.analysis);
  const progress = useSim((s) => s.progress);
  if (!running) return null;
  const errors = res?.diagnostics.filter((d) => d.severity === 'error' && d.code.startsWith('sim-')).length ?? 0;
  const bad = errors > 0 || (res !== null && !res.ok);
  return (
    <span
      className={`flex shrink-0 items-center gap-1.5 rounded px-1.5 py-0.5 font-medium ${bad ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}
      data-testid="sim-chip"
    >
      <span className={`h-2 w-2 rounded-full ${bad ? 'bg-red-500' : 'animate-pulse bg-emerald-500'}`} />
      {analysis === 'tran' ? 'Transient' : 'DC simulation'}
      {bad ? ` · ${errors || 1} ${errors > 1 ? 'errors' : 'error'}` : progress !== null ? ` · ${Math.round(progress * 100)} %` : ' running'}
    </span>
  );
}
