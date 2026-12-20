// V2 toolbar group: Run / Stop simulation, the analysis (DC / Transient, saved with the project,
// undoable) and the Probe tool.
import { useEffect, useRef, useState } from 'react';
import { useEditor } from '../../store/editorStore';
import { analysisOf, withSimSetup } from '../setup';
import { toggleSim, useSim } from './simStore';
import { SetupFields } from './WaveViewer';
import { usePlayback } from '../playback/lock';

const btn = (active: boolean, tone: 'run' | 'stop' | 'tool') =>
  `flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium transition-colors @min-[1000px]:h-[38px] ${
    tone === 'stop'
      ? 'bg-red-50 text-red-700 hover:bg-red-100'
      : tone === 'run'
        ? 'text-emerald-700 hover:bg-emerald-50'
        : active
          ? 'bg-blue-100 text-blue-700'
          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
  }`;

export function SimToolbar() {
  const running = useSim((s) => s.running);
  const probing = useEditor((s) => s.tool.kind === 'probe');
  const setTool = useEditor((s) => s.setTool);
  const analysis = useEditor((s) => analysisOf(s.doc));
  const label = analysis === 'tran' ? 'Transient' : 'DC';
  const replaying = usePlayback((s) => s.mode !== 'idle');
  return (
    <div className="flex items-center gap-0.5" data-testid="sim-toolbar">
      <button
        className={btn(running, running ? 'stop' : 'run')}
        onClick={toggleSim}
        data-testid="sim-run"
        aria-pressed={running}
        title={
          running
            ? 'Stop the simulation'
            : analysis === 'tran'
              ? 'Run a transient simulation (voltages and currents over time, shown in the waveform viewer; reruns when you edit)'
              : 'Run a DC simulation of the schematic (operating point; updates live while you edit)'
        }
      >
        {running ? (
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
            <rect x="2.5" y="2.5" width="9" height="9" rx="1.2" fill="currentColor" />
          </svg>
        ) : (
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
            <path d="M3.5 2.2v9.6L11.6 7z" fill="currentColor" />
          </svg>
        )}
        <span className="hidden @min-[1280px]:inline">{running ? 'Stop' : `Run ${label}`}</span>
      </button>
      <select
        className="h-7 shrink-0 rounded-md border border-slate-200 bg-white px-1 text-[12px] text-slate-700 hover:border-slate-300 focus:border-blue-400 focus:outline-none"
        value={analysis}
        disabled={replaying}
        onChange={(e) => {
          const s = useEditor.getState();
          s.commit(withSimSetup(s.doc, { analysis: e.target.value === 'tran' ? 'tran' : undefined }));
          (e.target as HTMLSelectElement).blur();
        }}
        data-testid="sim-analysis"
        title="Analysis: DC operating point, or Transient (over time). Saved with the project."
        aria-label="Simulation analysis"
      >
        <option value="dc">DC</option>
        <option value="tran">Transient</option>
      </select>
      {analysis === 'tran' && <TranSetupButton />}
      <button
        className={btn(probing, 'tool')}
        onClick={() => setTool(probing ? { kind: 'select' } : { kind: 'probe' })}
        data-testid="probe-tool"
        aria-pressed={probing}
        title="Probe: click a wire or pin to pin a voltage probe, a part to pin a current probe (saved with the project; values are not)"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M2.5 13.5 6 10" />
          <path d="M6 10l1.2 1.2 6.3-6.3a1.7 1.7 0 0 0-2.4-2.4L4.8 8.8z" />
        </svg>
        <span className="hidden @min-[1100px]:inline">Probe</span>
      </button>
    </div>
  );
}

/**
 * Transient settings before (and during) a run: duration, maximum time step and the initial
 * state, the same document fields as in the waveform viewer header.
 */
function TranSetupButton() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const summary = useEditor((s) => s.doc.simSetup);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) setOpen(false);
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key);
    };
  }, [open]);
  const custom = !!(summary?.stop || summary?.maxStep || summary?.start);
  return (
    <div className="relative" ref={box}>
      <button
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${open ? 'bg-blue-100 text-blue-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
        onClick={() => setOpen((o) => !o)}
        data-testid="sim-setup"
        aria-expanded={open}
        aria-label="Transient settings"
        title="Transient settings: duration, maximum time step, initial state (saved with the project)"
      >
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden>
          <path d="M2.5 4h6M11.5 4h2M2.5 8h2M7.5 8h6M2.5 12h7M12.5 12h1" />
          <circle cx="10" cy="4" r="1.5" />
          <circle cx="6" cy="8" r="1.5" />
          <circle cx="11" cy="12" r="1.5" />
        </svg>
        {custom && <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-blue-500" aria-hidden />}
      </button>
      {open && (
        <div className="absolute left-0 top-9 z-40 w-[260px] rounded-lg border border-slate-200 bg-white p-3 text-[12px] text-slate-700 shadow-lg" data-testid="sim-setup-popover">
          <div className="mb-2 font-medium text-slate-800">Transient settings</div>
          <SetupFields prefix="setup" stacked />
          <div className="mt-2 text-[11px] leading-snug text-slate-400">Empty = automatic. Times take SI prefixes: 20m = 20 ms, 500u = 500 µs.</div>
        </div>
      )}
    </div>
  );
}
