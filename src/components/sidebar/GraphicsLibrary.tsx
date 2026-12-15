import { useMemo } from 'react';
import { useEditor } from '../../store/editorStore';
import * as A from '../../editor/actions';
import { GRAPHIC_CATEGORIES, GRAPHIC_TEMPLATES, searchGraphics, type GraphicTemplate } from '../../editor/graphics/templates';
import { createGraphic } from '../../editor/graphics/create';
import { renderShape } from '../../editor/renderer/shapeRender';

/** One library graphic: click to place it (each canvas click places one; Esc ends). */
export function GraphicTile({ tpl }: { tpl: GraphicTemplate }) {
  const active = useEditor((s) => s.tool.kind === 'graphic' && s.tool.template === tpl.id);
  const markup = useMemo(() => renderShape(createGraphic(tpl, { x: tpl.w / 2, y: tpl.h / 2 }, 'thumb', 1), 'Arial, Helvetica, sans-serif', false), [tpl]);
  const pad = Math.max(tpl.w, tpl.h) * 0.08;
  return (
    <button
      className={`flex flex-col items-center gap-0.5 rounded p-1 text-[10.5px] leading-tight text-slate-600 hover:bg-blue-50 ${active ? 'bg-blue-100' : ''}`}
      title={`${tpl.name} — click, then click on the drawing to place (Esc ends)`}
      onClick={() => A.startGraphic(tpl.id)}
      data-testid={`gfx-${tpl.id}`}
    >
      <svg viewBox={`${-pad} ${-pad} ${tpl.w + 2 * pad} ${tpl.h + 2 * pad}`} className="h-9 w-12" dangerouslySetInnerHTML={{ __html: markup }} />
      <span className="line-clamp-2 text-center">{tpl.name}</span>
    </button>
  );
}

/** Graphics matching the sidebar search (shown under the symbol results). */
export function GraphicResults({ q }: { q: string }) {
  const found = useMemo(() => searchGraphics(q), [q]);
  if (!found.length) return null;
  return (
    <div className="mt-2" data-testid="gfx-search-results">
      <div className="px-1 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Graphics & Icons</div>
      <div className="grid grid-cols-3 gap-0.5">
        {found.map((t) => (
          <GraphicTile key={t.id} tpl={t} />
        ))}
      </div>
    </div>
  );
}

/** Step marker numbering: Auto Increment, the next number, Reset. */
export function StepNumbering() {
  const auto = useEditor((s) => s.stepAuto);
  const next = useEditor((s) => s.stepNext);
  const setAuto = useEditor((s) => s.setStepAuto);
  const setNext = useEditor((s) => s.setStepNext);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5 text-[11.5px] text-slate-600" data-testid="step-numbering">
      <label className="flex items-center gap-1" title="Each placed step marker takes the next number (1 → 2 → 3 …)">
        <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} data-testid="step-auto" />
        Auto number
      </label>
      <label className="flex items-center gap-1">
        Next
        <input type="number" min={1} className="input w-14 px-1 py-0.5 text-[11.5px]" value={next} onChange={(e) => setNext(e.target.valueAsNumber)} data-testid="step-next" />
      </label>
      <button className="rounded px-1.5 py-0.5 text-blue-700 hover:bg-blue-50" onClick={() => setNext(1)} data-testid="step-reset">
        Reset
      </button>
    </div>
  );
}

export const GRAPHIC_GROUPS = GRAPHIC_CATEGORIES.map((c) => [c, GRAPHIC_TEMPLATES.filter((t) => t.category === c)] as const);
