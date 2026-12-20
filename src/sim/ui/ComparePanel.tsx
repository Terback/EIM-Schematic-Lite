// Compare panel (V2 Milestone 7): checks that a breadboard build is wired as its schematic, and
// optionally that both simulate alike. Reading only: it selects, highlights and zooms, it never
// changes the document.

import { useEditor } from '../../store/editorStore';
import { useSim } from './simStore';
import { SEVERITY_COLOR } from './NetOverlay';
import {
  cancelSimCompare,
  chooseReferenceFile,
  focusFinding,
  focusSimRow,
  regionFromSelection,
  runSimCompare,
  useCompare,
  useComparison,
  type CompareResult,
  type Regions,
} from './compareUi';
import { TEMPLATE_NOTE } from '../verify/experiments';
import { simValue, type SimComparison, type SimRow } from '../verify/simCompare';

const SEVERITY_LABEL = { error: 'Error', warning: 'Check', info: 'Note' } as const;
export const STATUS_COLOR = { ok: '#16a34a', problem: '#dc2626', missing: '#d97706', extra: '#d97706' } as const;
const SIM_TONE: Record<SimComparison['status'], string> = {
  match: 'text-emerald-700',
  mismatch: 'text-red-700',
  unsupported: 'text-slate-600',
  failed: 'text-amber-700',
  nothing: 'text-slate-500',
};
const SIM_TITLE: Record<SimComparison['status'], string> = {
  match: 'Same results',
  mismatch: 'Different results',
  unsupported: 'Not simulated: unsupported part',
  failed: 'Not simulated: the simulation failed',
  nothing: 'Nothing to compare',
};
const MEASURE: Record<SimRow['measure'], string> = { dc: 'DC', min: 'min', max: 'max', avg: 'average', frequency: 'frequency' };

const btn = 'rounded border border-slate-200 px-2 py-0.5 text-[12px] text-slate-700 hover:bg-slate-50 disabled:opacity-50';

function summary(r: CompareResult): string {
  const problems = r.findings.filter((f) => f.severity !== 'info').length;
  const parts = `${r.matched.length} ${r.matched.length === 1 ? 'part' : 'parts'}, ${r.connections} ${r.connections === 1 ? 'connection' : 'connections'} compared`;
  return problems ? `${problems} ${problems === 1 ? 'difference' : 'differences'} · ${parts}` : parts;
}

function RegionRow({ which, label, ids }: { which: keyof Regions; label: string; ids?: string[] }) {
  const regions = useCompare((s) => s.regions);
  return (
    <div className="flex items-center gap-1.5" data-testid={`compare-region-${which}`}>
      <span className="w-[62px] shrink-0 text-slate-500">{label}</span>
      <span className="min-w-0 flex-1 truncate text-slate-700" data-testid={`compare-region-${which}-text`}>
        {ids ? `${ids.length} selected ${ids.length === 1 ? 'part' : 'parts'}` : 'Automatic'}
      </span>
      <button className={btn} title="Use the selected parts" onClick={() => regionFromSelection(which)} data-testid={`compare-region-${which}-set`}>
        Use selection
      </button>
      {ids && (
        <button
          className="rounded px-1 text-[14px] leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          title="Back to automatic"
          onClick={() => useCompare.getState().setRegions({ ...regions, [which]: undefined })}
          data-testid={`compare-region-${which}-clear`}
        >
          ×
        </button>
      )}
    </div>
  );
}

function SimSection({ r }: { r: CompareResult }) {
  const sim = useCompare((s) => s.sim);
  const focused = useCompare((s) => s.focused);
  const doc = useEditor((s) => s.doc);
  const res = sim.result;
  const outdated = !!res && sim.doc !== doc;
  const groups = new Map<string, { i: number; row: SimRow }[]>();
  (res?.rows ?? []).forEach((row, i) => groups.set(row.label, [...(groups.get(row.label) ?? []), { i, row }]));
  return (
    <div className="border-t border-slate-200 px-3 py-2" data-testid="compare-sim">
      <div className="flex items-center gap-1.5">
        <span className="font-semibold text-slate-800">Simulation</span>
        <select
          className="ml-auto rounded border border-slate-200 px-1 py-0.5 text-[12px]"
          value={sim.analysis}
          onChange={(e) => useCompare.getState().setSim({ analysis: e.target.value as 'auto' | 'dc' | 'tran', result: undefined, state: 'idle' })}
          data-testid="compare-sim-analysis"
        >
          <option value="auto">As the reference</option>
          <option value="dc">DC</option>
          <option value="tran">Transient</option>
        </select>
        {sim.state === 'running' ? (
          <button className={btn} onClick={cancelSimCompare} data-testid="compare-sim-cancel">
            Cancel
          </button>
        ) : (
          <button className={btn} disabled={!r.matched.length} onClick={() => void runSimCompare(r)} data-testid="compare-sim-run">
            {res ? 'Compare again' : 'Compare simulations'}
          </button>
        )}
      </div>
      {sim.state === 'running' && (
        <p className="mt-1.5 text-slate-500" data-testid="compare-sim-running">
          Simulating both circuits…
        </p>
      )}
      {!res && sim.state === 'idle' && (
        <p className="mt-1.5 text-[11.5px] text-slate-500">Simulates both circuits and compares node voltages and part currents (DC), or waveforms (transient).</p>
      )}
      {res && (
        <div className="mt-1.5" data-testid="compare-sim-result" data-status={res.status} data-outdated={outdated ? 'true' : 'false'}>
          <p className={`font-medium ${SIM_TONE[res.status]}`}>
            {SIM_TITLE[res.status]} ({res.analysis === 'dc' ? 'DC' : 'transient'})
          </p>
          <p className="text-[11.5px] text-slate-500" data-testid="compare-sim-summary">
            {res.summary}
          </p>
          {outdated && (
            <p className="mt-1 rounded bg-amber-50 px-1.5 py-0.5 text-[11.5px] text-amber-800" data-testid="compare-sim-outdated">
              The drawing changed after this comparison: compare again.
            </p>
          )}
          {res.problems.map((p, k) => (
            <p key={k} className="mt-1 text-[11.5px] text-slate-600" data-testid="compare-sim-problem" data-view={p.view}>
              <b>{p.view === 'schematic' ? 'Schematic' : 'Breadboard'}:</b> {p.message}
            </p>
          ))}
          {groups.size > 0 && (
            <table className="mt-1.5 w-full text-[11.5px] tabular-nums">
              <thead>
                <tr className="text-left text-slate-400">
                  <th className="font-normal" />
                  <th className="font-normal">Schematic</th>
                  <th className="font-normal">Breadboard</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {[...groups].map(([label, rows]) => [
                  <tr key={`h-${label}`}>
                    <td colSpan={4} className="pt-1 text-slate-600">
                      {label}
                    </td>
                  </tr>,
                  ...rows.map(({ i, row }) => (
                    <tr
                      key={i}
                      className={`cursor-pointer hover:bg-slate-50 ${focused?.kind === 'sim' && focused.i === i ? 'bg-amber-50' : ''}`}
                      onClick={() => focusSimRow(i, r, res.rows)}
                      data-testid="compare-sim-row"
                      data-ok={row.ok ? 'true' : 'false'}
                    >
                      <td className="pl-2 text-slate-400">{MEASURE[row.measure]}</td>
                      <td>{simValue(row.a, row.unit)}</td>
                      <td>{simValue(row.b, row.unit)}</td>
                      <td className={row.ok ? 'text-emerald-600' : 'font-semibold text-red-600'} title={`tolerance ±${simValue(row.tol, row.unit)}`}>
                        {row.ok ? '✓' : '✗'}
                      </td>
                    </tr>
                  )),
                ])}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * One side is missing in this drawing (no reference file, no regions): say what is there and offer
 * the three ways to get a comparison, instead of listing every part as "only in one view".
 */
function AbsentSide({ absent }: { absent: NonNullable<CompareResult['absent']> }) {
  const has = absent === 'both' ? 'This drawing has no parts to compare yet.' : absent === 'build' ? 'This drawing has a schematic but no breadboard build.' : 'This drawing has a breadboard build but no schematic.';
  const act = 'flex w-full flex-col rounded border border-slate-200 px-2 py-1.5 text-left hover:bg-slate-50';
  return (
    <div className="px-3 py-2" data-testid="compare-absent" data-absent={absent}>
      <p className="font-medium text-slate-600">{has}</p>
      <p className="mt-0.5 text-[11.5px] text-slate-500">Nothing is compared yet. Choose how to compare:</p>
      <div className="mt-1.5 flex flex-col gap-1.5">
        <button className={act} onClick={() => regionFromSelection('reference')} data-testid="compare-action-canvas">
          <span className="text-slate-800">Compare on this canvas</span>
          <span className="text-[11.5px] text-slate-500">Draw both versions here, select one and use it as the reference; the rest is compared with it.</span>
        </button>
        <button className={act} onClick={() => void chooseReferenceFile()} data-testid="compare-action-file">
          <span className="text-slate-800">Import a reference schematic…</span>
          <span className="text-[11.5px] text-slate-500">Check this drawing against a saved project file.</span>
        </button>
        <button className={act} onClick={() => useEditor.getState().setDialog({ type: 'experiments' })} data-testid="compare-action-experiment">
          <span className="text-slate-800">Open a practice experiment…</span>
          <span className="text-[11.5px] text-slate-500">Build a practice circuit against its reference (practice templates).</span>
        </button>
      </div>
    </div>
  );
}

export function ComparePanel() {
  const open = useCompare((s) => s.open);
  const reference = useCompare((s) => s.reference);
  const focused = useCompare((s) => s.focused);
  const regions = useCompare((s) => s.regions);
  const pairs = useCompare((s) => s.pairs);
  // The simulation panel (bottom right) is open while running: stay above it.
  const simOpen = useSim((s) => s.running);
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
    : regions.reference || regions.target
      ? 'Two regions of this drawing, matched by reference, kind and value.'
      : 'The schematic and the breadboard build in this drawing, matched by reference, kind and value.';

  return (
    <div
      className={`absolute right-3 top-3 z-20 flex ${simOpen ? 'max-h-[calc(45%-36px)]' : 'max-h-[calc(100%-24px)]'} w-[380px] flex-col rounded-lg border border-slate-200 bg-white text-[12.5px] text-slate-700 shadow-lg`}
      data-testid="compare-panel"
    >
      <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2">
        <span className="font-semibold text-slate-800">Compare schematic ↔ breadboard</span>
        <button className="ml-auto rounded px-1.5 text-[15px] leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Close" onClick={close} data-testid="compare-close">
          ×
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="border-b border-slate-100 px-3 py-2 text-[11.5px] leading-snug text-slate-500">
          <p data-testid="compare-source">{source}</p>
          {reference?.template && <p className="mt-1 text-slate-400">{TEMPLATE_NOTE}</p>}
          <div className="mt-1.5 flex gap-1.5">
            <button className={btn} onClick={() => void chooseReferenceFile()} data-testid="compare-file">
              Compare with a file…
            </button>
            {reference && (
              <button className={btn} onClick={() => useCompare.getState().setReference(null)} data-testid="compare-this">
                Use this drawing only
              </button>
            )}
          </div>
          <div className="mt-2 flex flex-col gap-1 text-[12px]">
            {!reference && <RegionRow which="reference" label="Reference" ids={regions.reference} />}
            <RegionRow which="target" label={reference ? 'Your build' : 'Build'} ids={regions.target} />
          </div>
        </div>
        {r.absent && <AbsentSide absent={r.absent} />}
        {!r.absent && (
        <div
          className={`px-3 py-2 font-medium ${nothing ? 'text-slate-500' : r.ok ? 'text-emerald-700' : 'text-red-700'}`}
          data-testid="compare-summary"
          data-ok={!nothing && r.ok ? 'true' : 'false'}
        >
          {nothing
            ? 'Nothing to compare yet.'
            : r.ok
              ? reference && r.current === 'schematic' && r.referenceSide !== 'b'
                ? `This drawing’s schematic matches the reference (${summary(r)}). Build it on a breadboard to check the wiring.`
                : `The breadboard matches the schematic (${summary(r)}).`
              : summary(r)}
        </div>
        )}
        {!nothing && (
          <div className="flex gap-3 px-3 pb-1 text-[11px] text-slate-500" data-testid="compare-legend">
            <span><span className="mr-1 inline-block h-2 w-2 rounded-sm border-2" style={{ borderColor: STATUS_COLOR.ok }} />matches</span>
            <span><span className="mr-1 inline-block h-2 w-2 rounded-sm border-2" style={{ borderColor: STATUS_COLOR.problem }} />wrong</span>
            <span><span className="mr-1 inline-block h-2 w-2 rounded-sm border-2 border-dashed" style={{ borderColor: STATUS_COLOR.missing }} />only in one view</span>
          </div>
        )}
        <div className="p-1.5 pt-0">
          {nothing && r.findings.length === 0 && !r.absent && (
            <p className="px-2 py-2 text-slate-500" data-testid="compare-empty">
              Draw the circuit as a schematic and build it on a breadboard, or compare with a file. Parts are matched by reference (R1, D1 …), kind and value.
            </p>
          )}
          {r.findings.map((f, i) => (
            <div
              key={`${f.kind}-${i}`}
              role="button"
              tabIndex={0}
              className={`flex w-full cursor-pointer gap-2 rounded px-2 py-1.5 text-left hover:bg-slate-50 ${focused?.kind === 'finding' && focused.i === i ? 'bg-amber-50' : ''}`}
              onClick={() => focusFinding(i, r)}
              data-testid="compare-finding"
              data-kind={f.kind}
              data-severity={f.severity}
            >
              <span className="mt-[5px] h-2 w-2 shrink-0 rounded-full" style={{ background: SEVERITY_COLOR[f.severity] }} title={SEVERITY_LABEL[f.severity]} />
              <span className="min-w-0">
                <span className="block">{f.message}</span>
                {f.hint && <span className="mt-0.5 block text-[11.5px] text-slate-500">{f.hint}</span>}
                {f.choices?.map((c) => (
                  <label key={c.b} className="mt-1 flex items-center gap-1.5 text-[12px]" onClick={(e) => e.stopPropagation()}>
                    <span className="text-slate-600">{c.bLabel} is</span>
                    <select
                      className="rounded border border-slate-200 px-1 py-0.5"
                      value={c.chosen}
                      onChange={(e) => useCompare.getState().confirmPair(e.target.value, c.b)}
                      data-testid="compare-choice"
                      data-b={c.b}
                    >
                      {c.options.map((o) => (
                        <option key={o.a} value={o.a}>
                          {o.label} in the schematic
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </span>
            </div>
          ))}
          {pairs.length > 0 && (
            <button className={`${btn} mx-2 my-1`} onClick={() => useCompare.getState().clearPairs()} data-testid="compare-reset-pairs">
              Forget my {pairs.length === 1 ? 'pairing' : 'pairings'} ({pairs.length})
            </button>
          )}
        </div>
        <SimSection r={r} />
      </div>
      <p className="border-t border-slate-200 px-3 py-1.5 text-[11px] leading-snug text-slate-400">
        Compares how the parts are connected, not where they are. Click a difference to see its pins, wires and holes. Nothing in your drawing is changed.
      </p>
    </div>
  );
}
