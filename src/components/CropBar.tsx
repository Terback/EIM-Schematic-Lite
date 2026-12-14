import { useEditor } from '../store/editorStore';
import { applyCrop, cancelCrop, resetCropRect } from '../editor/images/imageActions';

/** Floating bar while cropping an image (Enter / Esc / double-click work too). */
export function CropBar() {
  const tool = useEditor((s) => s.tool);
  if (tool.kind !== 'crop') return null;
  const c = tool.crop;
  return (
    <div
      className="absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-3 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-[12.5px] text-slate-700 shadow-lg"
      data-testid="crop-bar"
    >
      <span>Drag the edges or corners to crop; drag inside to move the crop.</span>
      <span className="tabular-nums text-slate-500" data-testid="crop-size">
        {Math.round(c.w)} × {Math.round(c.h)}
      </span>
      <button className="btn" onClick={resetCropRect} data-testid="crop-reset">
        Whole image
      </button>
      <button className="btn" onClick={cancelCrop} data-testid="crop-cancel">
        Cancel
      </button>
      <button className="btn-primary" onClick={applyCrop} data-testid="crop-apply">
        Apply crop
      </button>
    </div>
  );
}
