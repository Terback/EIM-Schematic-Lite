import { useState } from 'react';
import { useEditor } from '../../store/editorStore';
import { setWireColor } from '../../editor/tools/docOps';
import { ColorPicker, WIRE_COLORS } from '../ColorPicker';
import { Modal } from './Modal';
import type { SchematicDoc, WireEnd } from '../../types';
import { applyWireStyle, currentWireStyle, styleTargets, type WireStyleEdit } from '../../editor/tools/wireStyle';
import { MAX_JUMPER_RADIUS, MAX_JUMPER_WIDTH, MIN_JUMPER_WIDTH, WIRE_ENDS } from '../../editor/renderer/jumperRender';

/**
 * E / double-click on a wire (or E with several wires selected): wire properties.
 * Colour for any wire; style Schematic / Jumper, and for jumper wires thickness, corner radius
 * and the start / end connectors (applied to the whole jumper run).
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
  const [style0] = useState<WireStyleEdit>(() => currentWireStyle(base, ids));
  const [style, setStyle] = useState<WireStyleEdit>(style0);
  if (!wires.length) return null;
  const wireIds = wires.map((w) => w.id);
  const styleChanged = JSON.stringify(style) !== JSON.stringify(style0);

  const build = (c: string | undefined, st: WireStyleEdit, colorOn: boolean): SchematicDoc => {
    const targets = styleTargets(base, wireIds, st.jumper);
    let d = colorOn ? setWireColor(base, st.jumper || style0.jumper ? targets : wireIds, c) : base;
    if (JSON.stringify(st) !== JSON.stringify(style0)) d = applyWireStyle(d, targets, st);
    return d;
  };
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
    setDocTransient(build(c, style, true));
  };
  const previewStyle = (p: Partial<WireStyleEdit>) => {
    const next = { ...style, ...p };
    setStyle(next);
    setDocTransient(build(color, next, touched));
  };
  const finish = (c: string | undefined, colorOn = true) => {
    const next = build(c, style, colorOn);
    if (next !== base) commit(next, base);
    else restore();
    setDialog(null);
  };
  const n = wires.length;
  const chain = style.jumper || style0.jumper ? styleTargets(base, wireIds, true).length : n;

  const num = (label: string, key: 'width' | 'radius', min: number, max: number, step: number, testId: string) => (
    <label className="flex items-center gap-2 text-[12px] text-slate-600">
      <span className="w-24">{label}</span>
      <input
        type="number"
        className="input w-20"
        min={min}
        max={max}
        step={step}
        value={style[key]}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v)) previewStyle({ [key]: Math.min(max, Math.max(min, v)) });
        }}
        data-testid={testId}
      />
    </label>
  );
  const endSelect = (label: string, key: 'start' | 'end') => (
    <label className="flex items-center gap-2 text-[12px] text-slate-600">
      <span className="w-24">{label}</span>
      <select className="input w-40" value={style[key]} onChange={(e) => previewStyle({ [key]: e.target.value as WireEnd })} data-testid={`wire-${key}`}>
        {WIRE_ENDS.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <Modal
      title={n === 1 ? 'Wire colour' : `Wire colour — ${n} wires`}
      onClose={close}
      width={450}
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
            onClick={() => (mixed && !touched && !styleChanged ? close() : finish(color, !mixed || touched))}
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
          {style.jumper || style0.jumper
            ? `Applies to the whole jumper wire (${chain} segment${chain === 1 ? '' : 's'}).`
            : n === 1
              ? 'Applies to this wire segment.'
              : `Applies to ${n} selected wire segments.`}
          {mixed && !touched && ' They currently have different colours.'}
          {others > 0 &&
            ` ${others} other selected object${others === 1 ? '' : 's'} (components, text, junctions) ${others === 1 ? 'is' : 'are'} not affected.`}
        </p>
        <div className="rounded-md border border-slate-200 p-2.5">
          <div className="mb-2 flex gap-1" data-testid="wire-style-choice">
            {([['Schematic wire', false], ['Jumper wire', true]] as const).map(([name, on]) => (
              <button
                key={name}
                className={`rounded-md border px-2.5 py-1 text-[12px] ${style.jumper === on ? 'border-blue-500 bg-blue-50 text-blue-800' : 'border-slate-200 hover:bg-slate-50'}`}
                onClick={() => previewStyle({ jumper: on })}
                data-testid={on ? 'wire-jumper' : 'wire-schematic'}
              >
                {name}
              </button>
            ))}
          </div>
          {style.jumper && (
            <div className="space-y-1.5" data-testid="jumper-fields">
              {num('Thickness', 'width', MIN_JUMPER_WIDTH, MAX_JUMPER_WIDTH, 0.5, 'wire-width')}
              {num('Corner radius', 'radius', 0, MAX_JUMPER_RADIUS, 1, 'wire-radius')}
              {endSelect('Start connector', 'start')}
              {endSelect('End connector', 'end')}
              <p className="text-[11px] leading-snug text-slate-400">
                Start is where the wire was drawn from. Connectors are drawn so their tip (pin, socket, clip jaws) is exactly on the wire end.
              </p>
            </div>
          )}
        </div>
        <p className="text-[11.5px] leading-snug text-slate-400">Colour and style are cosmetic: they never change connections or junctions.</p>
      </div>
    </Modal>
  );
}
