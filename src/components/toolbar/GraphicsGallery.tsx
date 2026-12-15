import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useEditor } from '../../store/editorStore';
import * as A from '../../editor/actions';
import { GRAPHIC_CATEGORIES, GRAPHIC_TEMPLATES, searchGraphics, type GraphicTemplate } from '../../editor/graphics/templates';
import { createGraphic } from '../../editor/graphics/create';
import { renderShape } from '../../editor/renderer/shapeRender';

/** One library graphic: click to place it (each canvas click places one; Esc ends). */
export function GraphicTile({ tpl, onPick }: { tpl: GraphicTemplate; onPick?: () => void }) {
  const active = useEditor((s) => s.tool.kind === 'graphic' && s.tool.template === tpl.id);
  const markup = useMemo(() => renderShape(createGraphic(tpl, { x: tpl.w / 2, y: tpl.h / 2 }, 'thumb', 1), 'Arial, Helvetica, sans-serif', false), [tpl]);
  const pad = Math.max(tpl.w, tpl.h) * 0.08;
  return (
    <button
      className={`flex flex-col items-center gap-0.5 rounded p-1 text-[10.5px] leading-tight text-slate-600 hover:bg-blue-50 ${active ? 'bg-blue-100' : ''}`}
      title={`${tpl.name} — click, then click on the drawing to place (Esc ends)`}
      onClick={() => {
        onPick?.();
        A.startGraphic(tpl.id);
      }}
      data-testid={`gfx-${tpl.id}`}
    >
      <svg viewBox={`${-pad} ${-pad} ${tpl.w + 2 * pad} ${tpl.h + 2 * pad}`} className="h-9 w-12" dangerouslySetInnerHTML={{ __html: markup }} />
      <span className="line-clamp-2 text-center">{tpl.name}</span>
    </button>
  );
}

/**
 * Toolbar "Graphics & Icons" button: a searchable, categorised gallery (PowerPoint Insert Icons
 * style) with the step-marker numbering controls. Picking a graphic closes it and starts the
 * canvas placement (each click places one; Esc ends).
 */
export function GraphicsGallery({ button }: { button: (p: { open: boolean; toggle: () => void }) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string>('All');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc, true);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc, true);
    };
  }, [open]);
  const list = useMemo(() => searchGraphics(q).filter((t) => cat === 'All' || q.trim() || t.category === cat), [q, cat]);
  const groups = GRAPHIC_CATEGORIES.map((c) => [c, list.filter((t) => t.category === c)] as const).filter(([, l]) => l.length);
  const pick = () => setOpen(false);
  return (
    <div className="relative" ref={ref}>
      {button({ open, toggle: () => (open ? setOpen(false) : (setQ(''), setOpen(true))) })}
      {open && (
        <div className="absolute left-0 top-[calc(100%+6px)] z-40 w-[470px] rounded-lg border border-slate-200 bg-white shadow-xl" data-testid="graphics-popup">
          <div className="flex items-center gap-2 border-b border-slate-100 p-2">
            <input
              className="input flex-1 py-1 text-[12.5px]"
              placeholder="Search graphics and icons (arrow, warning, step …)"
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              data-testid="gfx-search"
            />
          </div>
          <div className="flex flex-wrap gap-1 border-b border-slate-100 px-2 py-1.5" role="tablist">
            {['All', ...GRAPHIC_CATEGORIES].map((c) => (
              <button
                key={c}
                role="tab"
                aria-selected={cat === c}
                className={`rounded-full px-2 py-0.5 text-[11.5px] ${cat === c && !q.trim() ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                onClick={() => {
                  setQ('');
                  setCat(c);
                }}
                data-testid={`gfx-tab-${c}`}
              >
                {c}
              </button>
            ))}
          </div>
          <StepNumbering />
          <div className="max-h-[380px] overflow-y-auto px-2 pb-2" data-testid="gfx-gallery">
            {groups.map(([c, l]) => (
              <div key={c}>
                <div className="px-1 pb-0.5 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{c}</div>
                <div className="grid grid-cols-6 gap-0.5">
                  {l.map((t) => (
                    <GraphicTile key={t.id} tpl={t} onPick={pick} />
                  ))}
                </div>
              </div>
            ))}
            {!groups.length && <p className="py-6 text-center text-[12px] text-slate-400">No matches</p>}
          </div>
        </div>
      )}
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

export const GRAPHIC_COUNT = GRAPHIC_TEMPLATES.length;
