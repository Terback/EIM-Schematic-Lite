import { useState } from 'react';
import type { LineDash, SchematicDoc, TextBoxLayout, TextFontFamily, TextVAlign } from '../../types';
import { useEditor } from '../../store/editorStore';
import { applyShapeStyle, isLine, styleShapes, type ShapeStyle } from '../../editor/geometry/shapes';
import { ANNOTATION_COLORS, ColorPicker } from '../ColorPicker';
import { Modal } from './Modal';
import { TextStyleFields } from './TextStyleFields';
import { GRAPHIC_BY_ID } from '../../editor/graphics/templates';

const WIDTHS = [0.5, 1, 1.5, 2, 3, 4, 6, 8];
const DASHES: { id: LineDash; label: string }[] = [
  { id: 'solid', label: 'Solid' },
  { id: 'dashed', label: 'Dashed' },
  { id: 'dotted', label: 'Dotted' },
];
const LAYOUTS: { id: TextBoxLayout; label: string; title: string }[] = [
  { id: 'wrap', label: 'Auto wrap', title: 'Wrap lines to the box width at the chosen size' },
  { id: 'fit', label: 'Fit to box', title: 'Wrap, and make the text smaller (never larger) until it fits the box' },
  { id: 'manual', label: 'Manual', title: 'Lines exactly as typed' },
];
const VALIGNS: { id: TextVAlign; label: string }[] = [
  { id: 'top', label: 'Top' },
  { id: 'middle', label: 'Middle' },
  { id: 'bottom', label: 'Bottom' },
];
const FONTS: { id: TextFontFamily | ''; label: string }[] = [
  { id: '', label: 'Theme' },
  { id: 'sans', label: 'Sans-serif' },
  { id: 'serif', label: 'Serif' },
  { id: 'mono', label: 'Monospace' },
];
const segBtn = (on: boolean) => `px-2 py-1 text-[12px] ${on ? 'bg-blue-600 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`;

const TYPE_NAMES = { rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', textbox: 'Text box', equation: 'Equation', image: 'Image', graphic: 'Graphic', table: 'Table' };

/**
 * E / double-click / right-click → Edit on annotation shapes. Every change previews live on the
 * document; Cancel restores it and OK records one undo step. With several shapes selected the
 * fields show the first shape and a change applies to every shape it suits.
 * `base`: the document before a just-drawn text box (Cancel then removes the box again).
 */
export function ShapeDialog({ ids, base }: { ids: string[]; base?: SchematicDoc }) {
  const commit = useEditor((s) => s.commit);
  const setDocTransient = useEditor((s) => s.setDocTransient);
  const setDialog = useEditor((s) => s.setDialog);
  const [open] = useState(() => useEditor.getState().doc);
  const start = base ?? open;
  const [patch, setPatch] = useState<ShapeStyle>({});
  const shapes = (open.shapes ?? []).filter((s) => ids.includes(s.id));
  if (!shapes.length) return null;

  const first = applyShapeStyle(shapes[0], patch);
  const anyLine = shapes.some(isLine);
  const anyBox = shapes.some((s) => !isLine(s));
  const anyRadius = shapes.some((s) => s.type === 'rect' || s.type === 'textbox');
  const tpl = first.graphic ? GRAPHIC_BY_ID[first.graphic.template] : undefined;
  const graphic = shapes.length === 1 && first.type === 'graphic' ? first : null;
  // Text boxes and callouts edit their text with the same fields.
  const textbox = shapes.length === 1 && (first.type === 'textbox' || (graphic && tpl?.textArea)) ? first : null;
  const n = shapes.length;

  const result = (p: ShapeStyle) => styleShapes(open, ids, p);
  const update = (p: ShapeStyle) => {
    const next = {
      ...patch,
      ...p,
      ...(p.label ? { label: { ...patch.label, ...p.label } } : {}),
      ...(p.graphic ? { graphic: { ...patch.graphic, ...p.graphic } } : {}),
    };
    setPatch(next);
    setDocTransient(result(next));
  };
  const close = () => {
    if (useEditor.getState().doc !== start) setDocTransient(start);
    setDialog(null);
  };
  const apply = () => {
    const next = result(patch);
    // A new text box left empty and invisible is not worth keeping.
    const empty = base && textbox && textbox.type === 'textbox' && !textbox.label?.text.trim() && !textbox.stroke && !textbox.fill;
    if (empty || next === start) close();
    else {
      commit(next, start);
      setDialog(null);
    }
  };

  const row = 'grid grid-cols-[88px_1fr] items-center gap-x-2 gap-y-2.5';
  const lab = 'text-[12px] text-slate-600';

  return (
    <Modal
      title={n === 1 ? (tpl ? tpl.name : `${TYPE_NAMES[first.type]}${textbox ? '' : ' style'}`) : `Shape style — ${n} shapes`}
      onClose={close}
      width={470}
      footer={
        <>
          <button className="btn" onClick={close} data-testid="shape-cancel">
            Cancel
          </button>
          <button className="btn-primary" onClick={apply} data-testid="shape-ok">
            OK
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {graphic && tpl && (
          <div className={row} data-testid="graphic-fields">
            {tpl.marker && (
              <>
                <span className={lab}>{tpl.marker === 'letter' ? 'Letter' : 'Number'}</span>
                <div className="flex items-center gap-3">
                  <input
                    className="input w-20 py-1"
                    autoFocus
                    maxLength={12}
                    value={graphic.graphic?.text ?? ''}
                    onChange={(e) => update({ graphic: { text: e.target.value } })}
                    data-testid="graphic-text"
                  />
                  <span className={lab}>Text colour</span>
                </div>
                <span />
                <ColorPicker
                  value={graphic.graphic?.textColor ?? tpl.textColor}
                  onChange={(c) => update({ graphic: { textColor: c ?? tpl.textColor } })}
                  presets={ANNOTATION_COLORS}
                  noneLabel="Default"
                  testId="graphic-text-color"
                />
              </>
            )}
            {tpl.arrow && (
              <>
                <span className={lab}>Arrow</span>
                <div className="flex flex-wrap items-center gap-2 text-[12px] text-slate-600">
                  Length
                  <input type="number" className="input w-16 py-1" min={4} step={5} value={Math.round(graphic.w)} onChange={(e) => Number.isFinite(e.target.valueAsNumber) && update({ w: e.target.valueAsNumber })} data-testid="graphic-length" />
                  Width
                  <input type="number" className="input w-14 py-1" min={0.5} step={1} value={graphic.graphic?.shaft ?? tpl.arrow.shaft} onChange={(e) => Number.isFinite(e.target.valueAsNumber) && update({ graphic: { shaft: e.target.valueAsNumber } })} data-testid="graphic-shaft" />
                  Head
                  <input type="number" className="input w-14 py-1" min={1} step={1} value={graphic.graphic?.head ?? tpl.arrow.head} onChange={(e) => Number.isFinite(e.target.valueAsNumber) && update({ graphic: { head: e.target.valueAsNumber } })} data-testid="graphic-head" />
                </div>
              </>
            )}
            <span className={lab}>Size</span>
            <div className="flex items-center gap-2 text-[12px] text-slate-600">
              W
              <input
                type="number"
                className="input w-16 py-1"
                min={4}
                value={Math.round(graphic.w)}
                onChange={(e) => Number.isFinite(e.target.valueAsNumber) && update(graphic.lockAspect ? { w: e.target.valueAsNumber, h: (e.target.valueAsNumber * graphic.h) / graphic.w } : { w: e.target.valueAsNumber })}
                data-testid="graphic-w"
              />
              H
              <input
                type="number"
                className="input w-16 py-1"
                min={4}
                value={Math.round(graphic.h)}
                onChange={(e) => Number.isFinite(e.target.valueAsNumber) && update(graphic.lockAspect ? { h: e.target.valueAsNumber, w: (e.target.valueAsNumber * graphic.w) / graphic.h } : { h: e.target.valueAsNumber })}
                data-testid="graphic-h"
              />
            </div>
            <span className={lab}>Opacity</span>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={5}
                max={100}
                step={5}
                className="w-48"
                value={Math.round((graphic.graphic?.opacity ?? 1) * 100)}
                onChange={(e) => update({ graphic: { opacity: e.target.valueAsNumber / 100 } })}
                data-testid="graphic-opacity"
              />
              <span className="w-10 text-[12px] text-slate-600">{Math.round((graphic.graphic?.opacity ?? 1) * 100)}%</span>
            </div>
          </div>
        )}
        {textbox && (
          <div>
            <label className="label">Text</label>
            <textarea
              className="input min-h-20 resize-y"
              autoFocus
              value={textbox.label?.text ?? ''}
              onChange={(e) => update({ label: { text: e.target.value } })}
              onKeyDown={(e) => e.key === 'Enter' && e.ctrlKey && (e.preventDefault(), apply())}
              placeholder="Text (Enter for a new line, Ctrl+Enter for OK)"
              data-testid="shape-text"
            />
            <div className="mt-2">
              <TextStyleFields
                value={{
                  size: textbox.label?.size ?? 12,
                  color: textbox.label?.color,
                  bold: !!textbox.label?.bold,
                  italic: !!textbox.label?.italic,
                  align: textbox.label?.align ?? 'left',
                }}
                onChange={(p) => update({ label: { ...p, ...(p.color === undefined && 'color' in p ? { color: '#1f2937' } : {}) } })}
                noneLabel="Dark gray"
                testId="shape-text-style"
              />
            </div>
            <div className="mt-2 grid grid-cols-[88px_1fr] items-center gap-x-2 gap-y-2">
              <span className="text-[12px] text-slate-600">Layout</span>
              <div className="flex w-fit overflow-hidden rounded border border-slate-300" role="group" aria-label="Text layout">
                {LAYOUTS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    title={m.title}
                    className={segBtn((textbox.label?.layout ?? 'manual') === m.id)}
                    onClick={() => update({ label: { layout: m.id } })}
                    data-testid={`shape-layout-${m.id}`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <span className="text-[12px] text-slate-600">Vertical</span>
              <div className="flex items-center gap-3">
                <div className="flex w-fit overflow-hidden rounded border border-slate-300" role="group" aria-label="Vertical alignment">
                  {VALIGNS.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      className={segBtn((textbox.label?.valign ?? 'middle') === v.id)}
                      onClick={() => update({ label: { valign: v.id } })}
                      data-testid={`shape-valign-${v.id}`}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-1.5 text-[12px] text-slate-600">
                  Padding
                  <input
                    type="number"
                    className="input w-16 py-1"
                    min={0}
                    max={100}
                    step={1}
                    value={textbox.label?.padding ?? 4}
                    onChange={(e) => e.target.value !== '' && update({ label: { padding: Number(e.target.value) } })}
                    data-testid="shape-padding"
                  />
                </label>
              </div>
              <span className="text-[12px] text-slate-600">Font</span>
              <select
                className="input w-40 py-1"
                value={textbox.label?.font ?? ''}
                onChange={(e) => update({ label: { font: (e.target.value || undefined) as TextFontFamily | undefined } })}
                data-testid="shape-font"
              >
                {FONTS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div className={row}>
          <span className={lab}>{anyLine && !anyBox ? 'Colour' : 'Outline'}</span>
          <ColorPicker
            value={first.stroke ?? undefined}
            onChange={(c) => update({ stroke: c ?? null })}
            presets={ANNOTATION_COLORS}
            noneLabel="No outline"
            allowNone={!(anyLine && !anyBox)}
            testId="shape-stroke"
          />
          <span className={lab}>Width</span>
          <div className="flex items-center gap-3">
            <select
              className="input w-20 py-1"
              value={first.strokeWidth}
              onChange={(e) => update({ strokeWidth: Number(e.target.value) })}
              data-testid="shape-width"
            >
              {(WIDTHS.includes(first.strokeWidth) ? WIDTHS : [...WIDTHS, first.strokeWidth].sort((a, b) => a - b)).map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
            <div className="flex overflow-hidden rounded border border-slate-300" role="group" aria-label="Line style">
              {DASHES.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  className={`px-2.5 py-1 text-[12px] ${first.dash === d.id ? 'bg-blue-50 font-semibold text-blue-700' : 'text-slate-600 hover:bg-slate-50'}`}
                  aria-pressed={first.dash === d.id}
                  onClick={() => update({ dash: d.id })}
                  data-testid={`shape-dash-${d.id}`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          {anyLine && (
            <>
              <span className={lab}>Arrowheads</span>
              <div className="flex gap-4 text-[12px] text-slate-600">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={!!first.arrowStart} onChange={(e) => update({ arrowStart: e.target.checked })} data-testid="shape-arrow-start" />
                  Start
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={!!first.arrowEnd} onChange={(e) => update({ arrowEnd: e.target.checked })} data-testid="shape-arrow-end" />
                  End
                </label>
              </div>
            </>
          )}

          {anyBox && (
            <>
              <span className={lab}>Fill</span>
              <ColorPicker
                value={first.fill ?? undefined}
                onChange={(c) => update({ fill: c ?? null })}
                presets={ANNOTATION_COLORS}
                noneLabel="Transparent"
                testId="shape-fill"
              />
              <span className={lab}>Fill opacity</span>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  className="w-48"
                  disabled={!first.fill}
                  value={Math.round(first.fillOpacity * 100)}
                  onChange={(e) => update({ fillOpacity: e.target.valueAsNumber / 100 })}
                  data-testid="shape-opacity"
                />
                <span className="w-10 text-[12px] text-slate-600">{Math.round(first.fillOpacity * 100)}%</span>
              </div>
              <span className={lab}>Rotation</span>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  className="input w-20 py-1"
                  step={15}
                  value={first.rotation}
                  onChange={(e) => Number.isFinite(e.target.valueAsNumber) && update({ rotation: e.target.valueAsNumber })}
                  data-testid="shape-rotation"
                />
                <span className="text-[11.5px] text-slate-500">degrees, clockwise (R turns 90°)</span>
              </div>
            </>
          )}

          {anyRadius && (
            <>
              <span className={lab}>Corner radius</span>
              <input
                type="number"
                className="input w-20 py-1"
                min={0}
                step={2}
                value={first.radius ?? 0}
                onChange={(e) => Number.isFinite(e.target.valueAsNumber) && update({ radius: e.target.valueAsNumber })}
                data-testid="shape-radius"
              />
            </>
          )}
        </div>
        <p className="text-[11.5px] leading-snug text-slate-400">
          Shapes are annotations only: they never connect to pins or wires. Right-click a shape to change its stacking order.
        </p>
      </div>
    </Modal>
  );
}
