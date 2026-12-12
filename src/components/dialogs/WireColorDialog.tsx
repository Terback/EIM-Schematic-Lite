import { useState } from 'react';
import { useEditor } from '../../store/editorStore';
import { setWireColor } from '../../editor/tools/docOps';
import { ColorPicker, WIRE_COLORS } from '../ColorPicker';
import { Modal } from './Modal';

/**
 * E / double-click on a wire (or E with several wires selected): colour editor.
 * Changes preview live on the document as it was when the dialog opened; Cancel restores it,
 * Apply / Reset commit a single undo step.
 */
export function WireColorDialog({ ids, others = 0 }: { ids: string[]; others?: number }) {
  const commit = useEditor((s) => s.commit);
  const setDocTransient = useEditor((s) => s.setDocTransient);
  const setDialog = useEditor((s) => s.setDialog);
  const [base] = useState(() => useEditor.getState().doc);
  const wires = base.wires.filter((w) => ids.includes(w.id));
  const initial = new Set(wires.map((w) => w.color ?? ''));
  const mixed = initial.size > 1;
  const [color, setColorState] = useState<string | undefined>(mixed ? undefined : wires[0]?.color);
  const [touched, setTouched] = useState(false);
  if (!wires.length) return null;
  const wireIds = wires.map((w) => w.id);

  const restore = () => {
    if (useEditor.getState().doc !== base) setDocTransient(base);
  };
  const close = () => {
    restore();
    setDialog(null);
  };
  const preview = (c: string | undefined) => {
    setColorState(c);
    setTouched(true);
    setDocTransient(setWireColor(base, wireIds, c));
  };
  const finish = (c: string | undefined) => {
    const next = setWireColor(base, wireIds, c);
    if (next !== base) commit(next, base);
    else restore();
    setDialog(null);
  };
  const n = wires.length;

  return (
    <Modal
      title={n === 1 ? 'Wire colour' : `Wire colour — ${n} wires`}
      onClose={close}
      width={430}
      footer={
        <>
          <button className="btn mr-auto" onClick={() => finish(undefined)} data-testid="wire-color-reset" title="Use the theme wire colour">
            Reset to default
          </button>
          <button className="btn" onClick={close} data-testid="wire-color-cancel">
            Cancel
          </button>
          <button
            className="btn-primary"
            onClick={() => (mixed && !touched ? close() : finish(color))}
            data-testid="wire-color-apply"
            autoFocus
          >
            Apply
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <ColorPicker value={color} onChange={preview} presets={WIRE_COLORS} noneLabel="Default theme" testId="wire-colors" />
        <p className="text-[11.5px] leading-snug text-slate-500" data-testid="wire-color-scope">
          {n === 1 ? 'Applies to this wire segment.' : `Applies to ${n} selected wire segments.`}
          {mixed && !touched && ' They currently have different colours.'}
          {others > 0 &&
            ` ${others} other selected object${others === 1 ? '' : 's'} (components, text, junctions) ${others === 1 ? 'is' : 'are'} not affected.`}
        </p>
        <p className="text-[11.5px] leading-snug text-slate-400">Colour is cosmetic: it never changes connections or junctions.</p>
      </div>
    </Modal>
  );
}
