import { useEditor } from '../store/editorStore';
import { cancelRegion, confirmRegion } from '../editor/actions';
import { validRegion } from '../editor/tools/region';

/** Floating bar while choosing a Selected Region for export (Enter / Esc work too). */
export function RegionBar() {
  const tool = useEditor((s) => s.tool);
  if (tool.kind !== 'region') return null;
  const ok = validRegion(tool.rect);
  return (
    <div
      className="absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[12.5px] text-slate-700 shadow-lg"
      data-testid="region-bar"
    >
      <span>
        {ok ? 'Drag the edges or corners to adjust, or drag inside to move.' : 'Drag on the canvas to choose the export region.'}
      </span>
      {tool.rect && (
        <span className="tabular-nums text-slate-500" data-testid="region-size">
          {tool.rect.w} × {tool.rect.h}
        </span>
      )}
      <button className="btn" onClick={cancelRegion} data-testid="region-cancel">
        Cancel
      </button>
      <button className="btn-primary" disabled={!ok} onClick={confirmRegion} data-testid="region-ok">
        Use region
      </button>
    </div>
  );
}
