import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useEditor } from '../../store/editorStore';
import * as A from '../../editor/actions';
import {
  clampEquationSize,
  createEquationShape,
  DEFAULT_EQUATION_COLOR,
  DEFAULT_EQUATION_SIZE,
  EQUATION_SNIPPETS,
  EQUATION_TEMPLATES,
  equationFontSize,
  GREEK_LETTERS,
  insertSnippet,
  MAX_EQUATION_SIZE,
  MIN_EQUATION_SIZE,
  updateEquationShape,
} from '../../editor/math/equation';
import type { LatexResult } from '../../editor/math/mathjaxRender';
import type { ShapeEquation } from '../../types';
import { newId } from '../../utils/id';
import { ANNOTATION_COLORS, ColorPicker } from '../ColorPicker';
import { Modal } from './Modal';

type Render = (src: string) => LatexResult;

/**
 * Shapes → Math Equation, or E / double-click / right-click → Edit on an equation. LaTeX input
 * with a live preview, font size and colour. The renderer (MathJax, bundled) is loaded the first
 * time this dialog opens. A new equation then follows the cursor until clicked into place; an
 * edit is one undo step.
 */
export function EquationDialog({ id }: { id?: string }) {
  const commit = useEditor((s) => s.commit);
  const setDialog = useEditor((s) => s.setDialog);
  const [doc] = useState(() => useEditor.getState().doc);
  const shape = id ? (doc.shapes ?? []).find((x) => x.id === id && x.type === 'equation') : undefined;
  const [latex, setLatex] = useState(shape?.equation?.latex ?? '');
  const [initialSize] = useState(() => (shape ? Math.round(equationFontSize(shape) * 10) / 10 : DEFAULT_EQUATION_SIZE));
  const [size, setSize] = useState(initialSize);
  const [color, setColor] = useState(shape?.equation?.color ?? DEFAULT_EQUATION_COLOR);
  const [render, setRender] = useState<Render | null>(null);
  const [loadError, setLoadError] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  /** Caret to restore after an insertion, set as soon as React has committed the new text. */
  const caret = useRef<number | null>(null);

  useLayoutEffect(() => {
    const el = input.current;
    if (caret.current === null || !el) return;
    el.focus();
    el.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [latex]);

  useEffect(() => {
    let live = true;
    import('../../editor/math/mathjaxRender')
      .then((m) => live && setRender(() => m.renderLatex))
      .catch(() => live && setLoadError(true));
    return () => {
      live = false;
    };
  }, []);

  const result = useMemo(() => (render ? render(latex) : null), [render, latex]);
  const sizeOk = Number.isFinite(size) && size >= MIN_EQUATION_SIZE && size <= MAX_EQUATION_SIZE;
  const ok = !!result?.ok && sizeOk;
  const close = () => setDialog(null);

  /** Insert at the caret (wrapping any selection), then put the caret where typing continues. */
  const insert = (snippet: string) => {
    const el = input.current;
    const start = el?.selectionStart ?? latex.length;
    const end = el?.selectionEnd ?? latex.length;
    const r = insertSnippet(latex, start, end, snippet);
    // Focus and caret come back in the layout effect, before the next key press is handled
    // (a later animation frame could lose keys typed straight after the click).
    caret.current = r.caret;
    setLatex(r.text);
  };

  const apply = () => {
    if (!result?.ok || !sizeOk) return;
    const eq: ShapeEquation = { latex, color, vb: result.vb, svg: result.svg };
    if (!shape) {
      setDialog(null);
      A.placeEquation(createEquationShape(newId('s'), { x: 0, y: 0 }, eq, size));
      return;
    }
    // The field shows a rounded size: untouched, the exact one is kept.
    const exact = size === initialSize ? equationFontSize(shape) : clampEquationSize(size);
    const next = updateEquationShape(shape, eq, exact);
    const same = JSON.stringify(next) === JSON.stringify(shape);
    if (!same) commit({ ...doc, shapes: doc.shapes.map((x) => (x.id === shape.id ? next : x)) }, doc);
    setDialog(null);
  };

  const preview = result?.ok ? result : null;
  const lab = 'text-[12px] text-slate-600';

  return (
    <Modal
      title={shape ? 'Edit equation' : 'Math equation'}
      onClose={close}
      width={520}
      footer={
        <>
          <button className="btn" onClick={close} data-testid="eq-cancel">
            Cancel
          </button>
          <button className="btn-primary" onClick={apply} disabled={!ok} data-testid="eq-ok">
            {shape ? 'OK' : 'Insert'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label="Insert">
          {EQUATION_SNIPPETS.map((s) => (
            <button
              key={s.id}
              type="button"
              className="btn h-7 min-w-8 px-1.5 text-[13px]"
              title={`${s.title} (${s.latex.replace('$', '…')})`}
              aria-label={s.title}
              onClick={() => insert(s.latex)}
              data-testid={`eq-snippet-${s.id}`}
            >
              {s.label}
            </button>
          ))}
          <select
            className="input h-7 w-auto py-0 text-[13px]"
            value=""
            onChange={(e) => e.target.value && insert(e.target.value)}
            aria-label="Greek letter"
            data-testid="eq-greek"
          >
            <option value="">αβγ…</option>
            {GREEK_LETTERS.map((g) => (
              <option key={g.latex} value={g.latex}>
                {g.char} {g.latex.trim()}
              </option>
            ))}
          </select>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="label mb-0" htmlFor="eq-latex">
              LaTeX
            </label>
            <select
              className="input h-7 w-auto py-0 text-[12px]"
              value=""
              onChange={(e) => {
                const t = EQUATION_TEMPLATES.find((x) => x.id === e.target.value);
                if (t) setLatex(t.latex);
              }}
              aria-label="Equation template"
              data-testid="eq-template"
            >
              <option value="">Templates…</option>
              {EQUATION_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <textarea
            id="eq-latex"
            ref={input}
            className="input h-20 resize-y font-mono text-[13px]"
            value={latex}
            onChange={(e) => setLatex(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                apply();
              }
            }}
            placeholder={'e.g. V=IR   (Enter starts a new line, Ctrl+Enter inserts)'}
            spellCheck={false}
            autoFocus
            data-testid="eq-latex"
          />
        </div>

        <div
          className="flex min-h-[84px] items-center justify-center overflow-auto rounded-md border border-slate-200 bg-white p-3"
          data-testid="eq-preview"
          aria-live="polite"
        >
          {loadError ? (
            <span className="text-[12px] text-red-600">The equation renderer could not be loaded.</span>
          ) : !render ? (
            <span className="text-[12px] text-slate-500">Loading equation renderer…</span>
          ) : preview ? (
            <svg
              viewBox={`${preview.vb.x} ${preview.vb.y} ${preview.vb.w} ${preview.vb.h}`}
              width={(preview.vb.w * (sizeOk ? size : DEFAULT_EQUATION_SIZE)) / 1000}
              height={(preview.vb.h * (sizeOk ? size : DEFAULT_EQUATION_SIZE)) / 1000}
              style={{ maxWidth: '100%', maxHeight: 160, color }}
              fill="currentColor"
              dangerouslySetInnerHTML={{ __html: preview.svg }}
            />
          ) : (
            <span className="text-[12px] text-slate-400">Preview</span>
          )}
        </div>
        {result && !result.ok && (
          <p className="-mt-1 text-[12px] text-red-600" role="alert" data-testid="eq-error">
            {result.error}
          </p>
        )}

        <div className="grid grid-cols-[88px_1fr] items-center gap-x-2 gap-y-2.5">
          <span className={lab}>Font size</span>
          <div className="flex items-center gap-2">
            <input
              type="number"
              className="input w-24"
              min={MIN_EQUATION_SIZE}
              max={MAX_EQUATION_SIZE}
              step={1}
              value={Number.isFinite(size) ? size : ''}
              onChange={(e) => setSize(e.target.valueAsNumber)}
              data-testid="eq-size"
            />
            {!sizeOk && <span className="text-[11.5px] text-red-600">{`${MIN_EQUATION_SIZE}–${MAX_EQUATION_SIZE}`}</span>}
          </div>
          <span className={lab}>Colour</span>
          <ColorPicker value={color} onChange={(c) => c && setColor(c)} presets={ANNOTATION_COLORS} allowNone={false} testId="eq-colors" />
        </div>
        {!shape && <p className="text-[11.5px] text-slate-500">After Insert, the equation follows the cursor: click to place it (Esc cancels).</p>}
      </div>
    </Modal>
  );
}
