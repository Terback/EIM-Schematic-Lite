import { useState } from 'react';
import type { Point } from '../../types';
import { useEditor } from '../../store/editorStore';
import { updateText } from '../../editor/tools/docOps';
import { createText } from '../../editor/actions';
import { Modal } from './Modal';

/** T / L: create or edit free text and net labels. */
export function TextDialog({ id, at, textKind }: { id?: string; at?: Point; textKind: 'text' | 'label' }) {
  const doc = useEditor((s) => s.doc);
  const commit = useEditor((s) => s.commit);
  const setDialog = useEditor((s) => s.setDialog);
  const existing = id ? doc.texts.find((t) => t.id === id) : undefined;
  const [text, setText] = useState(existing?.text ?? '');
  const [size, setSize] = useState(existing?.size ?? 10);
  const [vertical, setVertical] = useState(existing?.rotation === 90);
  const isLabel = textKind === 'label';
  const close = () => setDialog(null);

  const apply = () => {
    const value = isLabel ? text.replace(/\n/g, ' ').trim() : text;
    if (existing) {
      if (!value.trim()) commit({ ...doc, texts: doc.texts.filter((t) => t.id !== id) });
      else commit(updateText(doc, existing.id, { text: value, size, rotation: vertical ? 90 : 0 }));
    } else if (at && value.trim()) {
      createText(at, value, textKind, { size, rotation: vertical ? 90 : 0 });
    }
    close();
  };

  return (
    <Modal
      title={`${existing ? 'Edit' : 'Add'} ${isLabel ? 'Label' : 'Text'}`}
      onClose={close}
      width={360}
      footer={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn-primary" onClick={apply} data-testid="text-ok">
            OK
          </button>
        </>
      }
    >
      <label className="label">{isLabel ? 'Net label' : 'Text'}</label>
      {isLabel ? (
        <input
          className="input"
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), apply())}
          placeholder="e.g. VOUT, SDA, CLK"
          data-testid="text-input"
        />
      ) : (
        <textarea
          className="input min-h-20 resize-y"
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), apply())}
          placeholder="Text (Shift+Enter for a new line)"
          data-testid="text-input"
        />
      )}
      <div className="mt-3 flex items-center gap-4">
        <label className="flex items-center gap-2 text-[12px] text-slate-600">
          Size
          <select className="input w-20 py-1" value={size} onChange={(e) => setSize(Number(e.target.value))}>
            {[7, 8, 10, 12, 14, 18, 24, 32].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-[12px] text-slate-600">
          <input type="checkbox" checked={vertical} onChange={(e) => setVertical(e.target.checked)} /> Vertical
        </label>
      </div>
    </Modal>
  );
}
