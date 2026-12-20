// Connections panel (V2 Milestone 1): live connectivity diagnostics of the drawing.
// Reading only: it selects and zooms, it never changes the document.

import { useEditor } from '../../store/editorStore';
import type { Severity } from '../netlist';
import { focusDiagnostic, useNetlist, useNetUi } from './netUi';
import { SEVERITY_COLOR } from './NetOverlay';

const SEVERITY_LABEL: Record<Severity, string> = { error: 'Error', warning: 'Check', info: 'Note' };

export function ConnectionsPanel() {
  const open = useEditor((s) => s.connectionsOpen);
  const setOpen = useEditor((s) => s.setConnectionsOpen);
  const focused = useNetUi((s) => s.focused);
  const nl = useNetlist(open);
  if (!open || !nl) return null;
  const count = (sev: Severity) => nl.diagnostics.filter((d) => d.severity === sev).length;
  const named = nl.nets.filter((n) => n.terminals.length > 1 || n.names.length).length;
  const warnings = count('error') + count('warning');

  return (
    <div
      className="absolute right-3 top-3 z-20 flex max-h-[calc(100%-24px)] w-[340px] flex-col rounded-lg border border-slate-200 bg-white text-[12.5px] text-slate-700 shadow-lg"
      data-testid="connections-panel"
    >
      <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2">
        <span className="font-semibold text-slate-800">Connections</span>
        <span className="tabular-nums text-slate-500" data-testid="connections-summary">
          {named} {named === 1 ? 'net' : 'nets'} · {warnings} to check · {count('info')} {count('info') === 1 ? 'note' : 'notes'}
        </span>
        <button
          className="ml-auto rounded px-1.5 text-[15px] leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          title="Close"
          onClick={() => {
            setOpen(false);
            useNetUi.getState().setFocused(null);
          }}
          data-testid="connections-close"
        >
          ×
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {nl.diagnostics.length === 0 ? (
          <p className="px-2 py-3 text-slate-500" data-testid="connections-clean">
            No connection problems found.
          </p>
        ) : (
          nl.diagnostics.map((d, i) => (
            <button
              key={`${d.code}-${i}`}
              className={`flex w-full gap-2 rounded px-2 py-1.5 text-left hover:bg-slate-50 ${i === focused ? 'bg-amber-50' : ''}`}
              onClick={() => focusDiagnostic(i)}
              data-testid="diagnostic"
              data-code={d.code}
              data-severity={d.severity}
            >
              <span className="mt-[5px] h-2 w-2 shrink-0 rounded-full" style={{ background: SEVERITY_COLOR[d.severity] }} title={SEVERITY_LABEL[d.severity]} />
              <span className="min-w-0">
                <span className="block">{d.message}</span>
                {d.hint && <span className="mt-0.5 block text-[11.5px] text-slate-500">{d.hint}</span>}
              </span>
            </button>
          ))
        )}
      </div>
      <p className="border-t border-slate-200 px-3 py-1.5 text-[11px] leading-snug text-slate-400">
        Checks how the parts are wired; it does not simulate the circuit. Point at a wire or pin and press <kbd className="kbd">`</kbd> to highlight its net.
      </p>
    </div>
  );
}
