// Compare panel (V2 Milestone 7): checks that a breadboard build is wired as its schematic.
// Reading only: it selects, highlights and zooms, it never changes the document.

import { useEditor } from '../../store/editorStore';
import { SEVERITY_COLOR } from './NetOverlay';
import { chooseReferenceFile, focusFinding, useCompare, useComparison, type CompareResult } from './compareUi';
import { TEMPLATE_NOTE } from '../verify/experiments';

const SEVERITY_LABEL = { error: 'Error', warning: 'Check', info: 'Note' } as const;

function summary(r: CompareResult): string {
  const problems = r.findings.filter((f) => f.severity !== 'info').length;
  const parts = `${r.matched.length} ${r.matched.length === 1 ? 'part' : 'parts'}, ${r.connections} ${r.connections === 1 ? 'connection' : 'connections'} compared`;
  return problems ? `${problems} ${problems === 1 ? 'difference' : 'differences'} · ${parts}` : parts;
}

export function ComparePanel() {
  const open = useCompare((s) => s.open);
  const reference = useCompare((s) => s.reference);
  const focused = useCompare((s) => s.focused);
  const r = useComparison();
  if (!open || !r) return null;
  const close = () => {
    useCompare.getState().setOpen(false);
    useEditor.getState().setNetHighlight(null);
  };
  const nothing = r.matched.length === 0;
  const source = reference
    ? reference.template
      ? `Reference: “${reference.title}” template (read-only). ${r.current === 'breadboard' ? 'Your build' : 'Your schematic'} is checked against it.`
      : `Reference: ${reference.title}. ${r.current === 'breadboard' ? 'This drawing’s breadboard' : 'This drawing’s schematic'} is checked against it.`
    : 'The schematic and the breadboard build in this drawing, matched by reference (R1, D1 …).';

  return (
    <div
      className="absolute right-3 top-3 z-20 flex max-h-[calc(100%-24px)] w-[360px] flex-col rounded-lg border border-slate-200 bg-white text-[12.5px] text-slate-700 shadow-lg"
      data-testid="compare-panel"
    >
      <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2">
        <span className="font-semibold text-slate-800">Compare schematic ↔ breadboard</span>
        <button
          className="ml-auto rounded px-1.5 text-[15px] leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          title="Close"
          onClick={close}
          data-testid="compare-close"
        >
          ×
        </button>
      </div>
      <div className="border-b border-slate-100 px-3 py-2 text-[11.5px] leading-snug text-slate-500">
        <p data-testid="compare-source">{source}</p>
        {reference?.template && <p className="mt-1 text-slate-400">{TEMPLATE_NOTE}</p>}
        <div className="mt-1.5 flex gap-1.5">
          <button className="rounded border border-slate-200 px-2 py-0.5 text-[12px] text-slate-700 hover:bg-slate-50" onClick={() => void chooseReferenceFile()} data-testid="compare-file">
            Compare with a file…
          </button>
          {reference && (
            <button className="rounded border border-slate-200 px-2 py-0.5 text-[12px] text-slate-700 hover:bg-slate-50" onClick={() => useCompare.getState().setReference(null)} data-testid="compare-this">
              Use this drawing only
            </button>
          )}
        </div>
      </div>
      <div
        className={`px-3 py-2 font-medium ${nothing ? 'text-slate-500' : r.ok ? 'text-emerald-700' : 'text-red-700'}`}
        data-testid="compare-summary"
        data-ok={!nothing && r.ok ? 'true' : 'false'}
      >
        {nothing
          ? 'Nothing to compare yet.'
          : r.ok
            ? reference && r.current === 'schematic'
              ? `This drawing’s schematic matches the reference (${summary(r)}). Build it on a breadboard to check the wiring.`
              : `The breadboard matches the schematic (${summary(r)}).`
            : summary(r)}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5 pt-0">
        {nothing && r.findings.length === 0 && (
          <p className="px-2 py-2 text-slate-500" data-testid="compare-empty">
            Draw the circuit as a schematic and build it on a breadboard, giving the same parts the same references (R1, D1 …), or compare with a file.
          </p>
        )}
        {r.findings.map((f, i) => (
          <button
            key={`${f.kind}-${i}`}
            className={`flex w-full gap-2 rounded px-2 py-1.5 text-left hover:bg-slate-50 ${i === focused ? 'bg-amber-50' : ''}`}
            onClick={() => focusFinding(i, r)}
            data-testid="compare-finding"
            data-kind={f.kind}
            data-severity={f.severity}
          >
            <span className="mt-[5px] h-2 w-2 shrink-0 rounded-full" style={{ background: SEVERITY_COLOR[f.severity] }} title={SEVERITY_LABEL[f.severity]} />
            <span className="min-w-0">
              <span className="block">{f.message}</span>
              {f.hint && <span className="mt-0.5 block text-[11.5px] text-slate-500">{f.hint}</span>}
            </span>
          </button>
        ))}
      </div>
      <p className="border-t border-slate-200 px-3 py-1.5 text-[11px] leading-snug text-slate-400">
        Compares how the parts are connected, not their positions. Click a difference to select the parts and highlight the strip.
      </p>
    </div>
  );
}
