// The Explanation panel (V2): the theory, a short software guide and "Try it yourself" for the
// open drawing (`doc.explanation`). A flex sibling of the canvas on the right: it never covers the
// circuit (the canvas gets narrower, its ResizeObserver keeps the view). Collapsed to a slim tab.
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEditor } from '../store/editorStore';
import { useSim } from '../sim/ui/simStore';
import { useContent, resetToOrigin } from './contentStore';
import { guideFor, GUIDE_TARGETS } from './explanation';
import { Markdown, Inline } from './Markdown';
import type { SchematicDoc } from '../types';
import { useEmbed } from '../share/embed';
import { usePanelSize } from '../ui/workspace';
import { Divider } from '../ui/Divider';

/** What the open drawing contains, for guide steps with `needs`. */
function hasContent(doc: SchematicDoc) {
  const sym = useEditor.getState().getSym;
  let breadboard = false;
  let schematic = false;
  for (const c of doc.components) {
    const d = sym(c.symbolId);
    if (d?.physical || d?.instrument) breadboard = true;
    else schematic = true;
  }
  return { schematic, breadboard, circuit: doc.components.length > 0 };
}

/**
 * A ring around the control a guide step points at (fixed position, follows layout changes).
 * Rendered on <body>, outside the panel's Interface Scale zoom: the rectangle is in visual px.
 */
function Highlight({ target }: { target: string }) {
  const [r, setR] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    let raf = 0;
    const tick = () => {
      const el = document.querySelector(`[data-testid="${CSS.escape(target)}"]`);
      const b = el?.getBoundingClientRect() ?? null;
      setR((p) => (b && p && b.x === p.x && b.y === p.y && b.width === p.width && b.height === p.height ? p : b && b.width ? b : null));
      raf = window.setTimeout(tick, 250);
    };
    tick();
    return () => clearTimeout(raf);
  }, [target]);
  if (!r) return null;
  return createPortal(
    <div
      className="pointer-events-none fixed z-40 rounded-md ring-2 ring-amber-400 ring-offset-1 transition-all"
      style={{ left: r.x - 3, top: r.y - 3, width: r.width + 6, height: r.height + 6, boxShadow: '0 0 0 4px rgba(251,191,36,0.25)' }}
      data-testid="guide-highlight"
      data-target={target}
    />,
    document.body,
  );
}

export function ExplanationPanel() {
  const ex = useEditor((s) => s.doc.explanation);
  const doc = useEditor((s) => s.doc);
  const { panelOpen, origin, step, setPanelOpen, setStep } = useContent();
  const running = useSim((s) => s.running);
  const embedded = useEmbed((s) => !!s.cfg);
  const [tab, setTab] = useState<'theory' | 'guide'>('theory');
  const has = useMemo(() => hasContent(doc), [doc]);
  const steps = useMemo(() => (ex ? guideFor(ex, has) : []), [ex, has]);
  const cur = Math.min(step, Math.max(0, steps.length - 1));
  // V2.0.1: width from the workspace layout (drag the left edge; double-click resets).
  const width = usePanelSize('explanation');
  useEffect(() => setTab('theory'), [ex]);
  if (!ex) return null;

  if (!panelOpen) {
    return (
      <button
        className="ui-zoom flex w-7 shrink-0 flex-col items-center gap-2 border-l border-slate-200 bg-white pt-3 text-[11.5px] font-medium text-slate-600 hover:bg-slate-50"
        onClick={() => setPanelOpen(true)}
        title="Show the explanation"
        data-testid="explanation-open"
      >
        <span style={{ writingMode: 'vertical-rl' }}>Explanation</span>
      </button>
    );
  }
  const target = tab === 'guide' ? steps[cur]?.target : undefined;
  return (
    <aside className="ui-zoom relative flex shrink-0 flex-col border-l border-slate-200 bg-white" style={{ width }} data-testid="explanation-panel">
      <Divider id="explanation" edge="left" label="Resize the explanation panel" size={width} />
      <div className="flex items-center gap-1 border-b border-slate-200 px-3 py-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold text-slate-800" data-testid="explanation-title">
            {ex.title || 'Explanation'}
          </div>
          {origin && !embedded && <div className="text-[10.5px] uppercase tracking-wide text-slate-400">{origin.kind === 'example' ? 'Example · editable copy' : 'Shared project · editable copy'}</div>}
        </div>
        {origin && !embedded && (
          <button
            className="rounded px-1.5 py-0.5 text-[11.5px] text-slate-600 hover:bg-slate-100 disabled:opacity-40"
            onClick={() => void resetToOrigin()}
            disabled={running}
            title={running ? 'Stop the simulation first' : `Restore "${origin.title}" as it was opened`}
            data-testid="content-reset"
          >
            Reset
          </button>
        )}
        <button className="rounded px-1.5 py-0.5 text-slate-500 hover:bg-slate-100" onClick={() => setPanelOpen(false)} title="Hide the explanation" data-testid="explanation-close">
          »
        </button>
      </div>
      {steps.length > 0 && (
        <div className="flex gap-1 border-b border-slate-200 px-3 pt-1.5 text-[12px]">
          {(['theory', 'guide'] as const).map((t) => (
            <button
              key={t}
              className={`-mb-px border-b-2 px-2 pb-1 ${tab === t ? 'border-blue-600 font-medium text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
              onClick={() => setTab(t)}
              data-testid={`explanation-tab-${t}`}
            >
              {t === 'theory' ? 'Theory' : `Quick guide (${steps.length})`}
            </button>
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2" data-testid="explanation-body">
        {tab === 'theory' ? (
          <>
            {ex.body.trim() && <Markdown source={ex.body} />}
            {ex.tryIt && ex.tryIt.length > 0 && (
              <div className="mt-3 rounded-md border border-emerald-200 bg-emerald-50/60 px-3 py-2" data-testid="explanation-tryit">
                <div className="mb-1 text-[12px] font-semibold text-emerald-800">Try it yourself</div>
                <ul className="list-disc space-y-0.5 pl-5 text-[12.5px] text-slate-700">
                  {ex.tryIt.map((t, i) => (
                    <li key={i}>
                      <Inline text={t} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        ) : (
          <div data-testid="guide">
            <div className="mb-2 text-[11px] text-slate-400" data-testid="guide-count">
              Step {cur + 1} of {steps.length}
            </div>
            <div className="min-h-[72px] text-[12.5px] leading-relaxed text-slate-700" data-testid="guide-text">
              <Inline text={steps[cur].text} />
            </div>
            <div className="mt-3 flex items-center gap-2">
              <button className="rounded border border-slate-300 px-2 py-0.5 text-[12px] hover:bg-slate-50 disabled:opacity-40" disabled={cur === 0} onClick={() => setStep(cur - 1)} data-testid="guide-prev">
                Previous
              </button>
              <button
                className="rounded border border-slate-300 px-2 py-0.5 text-[12px] hover:bg-slate-50 disabled:opacity-40"
                disabled={cur >= steps.length - 1}
                onClick={() => setStep(cur + 1)}
                data-testid="guide-next"
              >
                Next
              </button>
              <span className="flex-1" />
              <button className="text-[11.5px] text-slate-500 hover:underline" onClick={() => setTab('theory')}>
                Back to theory
              </button>
            </div>
            <div className="mt-3 text-[11px] text-slate-400">The guide is optional: you can work in the drawing at any time.</div>
          </div>
        )}
      </div>
      {target && GUIDE_TARGETS.has(target) && <Highlight target={target} />}
    </aside>
  );
}
