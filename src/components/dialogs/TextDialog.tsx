import { useState } from 'react';
import type { Point } from '../../types';
import { useEditor } from '../../store/editorStore';
import { updateText } from '../../editor/tools/docOps';
import { createText, type TextStyle } from '../../editor/actions';
import { Modal } from './Modal';
import { TEXT_SIZES, TextStyleFields, type TextStyleValue } from './TextStyleFields';

/** T / L: create or edit free text and net labels. Free text has colour, bold, italic and alignment. */
export function TextDialog({ id, at, textKind }: { id?: string; at?: Point; textKind: 'text' | 'label' }) {
  const doc = useEditor((s) => s.doc);
  const commit = useEditor((s) => s.commit);
  const setDialog = useEditor((s) => s.setDialog);
  const existing = id ? doc.texts.find((t) => t.id === id) : undefined;
  const [text, setText] = useState(existing?.text ?? '');
  const [style, setStyle] = useState<TextStyleValue>({
    size: existing?.size ?? 10,
    color: existing?.color,
    bold: !!existing?.bold,
    italic: !!existing?.italic,
    align: existing?.align ?? 'left',
  });
  const [vertical, setVertical] = useState(existing?.rotation === 90);
  const isLabel = textKind === 'label';
  const close = () => setDialog(null);

  const apply = () => {
    const value = isLabel ? text.replace(/\n/g, ' ').trim() : text;
    // Labels are net names: theme colour, left aligned, never italic (bold is part of the label look).
    const rotation: 0 | 90 = vertical ? 90 : 0;
    const opts: TextStyle = isLabel
      ? { size: style.size, rotation }
      : {
          size: style.size,
          rotation,
          color: style.color,
          bold: style.bold || undefined,
          italic: style.italic || undefined,
          align: style.align === 'left' ? undefined : style.align,
        };
    if (existing) {
      if (!value.trim()) commit({ ...doc, texts: doc.texts.filter((t) => t.id !== id) });
      else commit(updateText(doc, existing.id, { text: value, ...opts }));
    } else if (at && value.trim()) {
      createText(at, value, textKind, opts);
    }
    close();
  };

  return (
    <Modal
      title={`${existing ? 'Edit' : 'Add'} ${isLabel ? 'Label' : 'Text'}`}
      onClose={close}
      width={isLabel ? 360 : 430}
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
      <div className="mt-3">
        {isLabel ? (
          <label className="flex items-center gap-2 text-[12px] text-slate-600">
            Size
            <select className="input w-20 py-1" value={style.size} onChange={(e) => setStyle({ ...style, size: Number(e.target.value) })}>
              {TEXT_SIZES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <TextStyleFields value={style} onChange={(p) => setStyle({ ...style, ...p })} noneLabel="Theme colour" />
        )}
        <label className="mt-2.5 flex items-center gap-1.5 text-[12px] text-slate-600">
          <input type="checkbox" checked={vertical} onChange={(e) => setVertical(e.target.checked)} /> Vertical
        </label>
      </div>
    </Modal>
  );
}
