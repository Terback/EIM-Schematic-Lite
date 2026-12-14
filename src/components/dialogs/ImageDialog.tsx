import { useState } from 'react';
import { useEditor } from '../../store/editorStore';
import type { SchematicDoc } from '../../types';
import { normDeg } from '../../editor/geometry/shapes';
import { cropOf, isFullCrop } from '../../editor/images/images';
import { imageOpacityDoc, imageShape, resetCrop, startCrop } from '../../editor/images/imageActions';
import { Modal } from './Modal';

/**
 * E / double-click / right-click → Edit on an inserted image: opacity, rotation, aspect lock and
 * crop (Crop… opens the crop tool; Reset Crop shows the whole image). Changes preview live and
 * Apply commits one undo step; Cancel restores the document.
 */
export function ImageDialog({ id }: { id: string }) {
  const commit = useEditor((s) => s.commit);
  const setDocTransient = useEditor((s) => s.setDocTransient);
  const setDialog = useEditor((s) => s.setDialog);
  const [base] = useState(() => useEditor.getState().doc);
  const im = imageShape(base, id);
  const [opacity, setOpacity] = useState(Math.round((im?.s.image?.opacity ?? 1) * 100));
  const [rotation, setRotation] = useState(im?.s.rotation ?? 0);
  const [lock, setLock] = useState(im?.s.lockAspect !== false);
  if (!im) return null;
  const cropped = !isFullCrop(cropOf(im.s, im.a), im.a);

  const build = (o: number, r: number, l: boolean): SchematicDoc => {
    const d = imageOpacityDoc(base, id, o / 100);
    return {
      ...d,
      shapes: (d.shapes ?? []).map((x) => {
        if (x.id !== id) return x;
        const { lockAspect: _l, ...rest } = x;
        return { ...rest, rotation: normDeg(r), ...(l ? { lockAspect: true } : {}) };
      }),
    };
  };
  const preview = (o: number, r: number, l: boolean) => setDocTransient(build(o, r, l));
  /** Did the settings change (by value: an unchanged dialog never adds an undo step)? */
  const changed = (o: number, r: number, l: boolean) =>
    o !== Math.round((im.s.image?.opacity ?? 1) * 100) || normDeg(r) !== normDeg(im.s.rotation) || l !== (im.s.lockAspect !== false);
  const restore = () => {
    if (useEditor.getState().doc !== base) setDocTransient(base);
  };
  const close = () => {
    restore();
    setDialog(null);
  };
  const apply = () => {
    if (changed(opacity, rotation, lock)) commit(build(opacity, rotation, lock), base);
    else restore();
    setDialog(null);
  };
  const a = im.a;
  return (
    <Modal
      title="Image"
      onClose={close}
      width={430}
      footer={
        <>
          <button className="btn" onClick={close} data-testid="image-cancel">
            Cancel
          </button>
          <button className="btn-primary" onClick={apply} data-testid="image-apply" autoFocus>
            Apply
          </button>
        </>
      }
    >
      <div className="space-y-3 text-[12px] text-slate-600">
        <p data-testid="image-info">
          {a.type === 'svg' ? 'SVG (vector)' : 'PNG'} image, {Math.round(a.w)} × {Math.round(a.h)}
          {a.type === 'svg' ? ' units' : ' px'}
          {cropped ? ', cropped' : ''}. Stored in the project file.
        </p>
        <label className="flex items-center gap-2">
          <span className="w-24">Opacity</span>
          <input
            type="range"
            min={0}
            max={100}
            value={opacity}
            onChange={(e) => {
              const v = Number(e.target.value);
              setOpacity(v);
              preview(v, rotation, lock);
            }}
            className="flex-1"
            data-testid="image-opacity"
          />
          <span className="w-10 tabular-nums">{opacity} %</span>
        </label>
        <label className="flex items-center gap-2">
          <span className="w-24">Rotation</span>
          <input
            type="number"
            className="input w-20"
            value={rotation}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (!Number.isFinite(v)) return;
              setRotation(v);
              preview(opacity, v, lock);
            }}
            data-testid="image-rotation"
          />
          <span>° clockwise</span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={lock}
            onChange={(e) => {
              setLock(e.target.checked);
              preview(opacity, rotation, e.target.checked);
            }}
            data-testid="image-lock"
          />
          Keep the aspect ratio when resizing
        </label>
        <div className="flex gap-2">
          <button
            className="btn"
            onClick={() => {
              // Keep the other edits, then crop on the canvas.
              if (changed(opacity, rotation, lock)) commit(build(opacity, rotation, lock), base);
              else restore();
              startCrop(id);
            }}
            data-testid="image-crop"
          >
            Crop…
          </button>
          <button
            className="btn"
            disabled={!cropped}
            onClick={() => {
              restore();
              setDialog(null);
              resetCrop(id);
            }}
            data-testid="image-reset-crop"
          >
            Reset crop
          </button>
        </div>
        <p className="text-[11px] leading-snug text-slate-400">
          Cropping hides part of the picture without changing the stored image, so it can always be undone or reset.
        </p>
      </div>
    </Modal>
  );
}
