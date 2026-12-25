import { useState } from 'react';
import { useEditor } from '../../store/editorStore';
import { setWireColor } from '../../editor/tools/docOps';
import { ColorPicker, WIRE_COLORS } from '../ColorPicker';
import { Modal } from './Modal';
import type { SchematicDoc, WireEnd } from '../../types';
import { applyWireStyleIds, currentWireStyle, styleTargets, type WireStyleEdit } from '../../editor/tools/wireStyle';
import { MAX_JUMPER_RADIUS, MAX_JUMPER_WIDTH, MIN_JUMPER_WIDTH, WIRE_ENDS, jumperRadius, jumperRuns } from '../../editor/renderer/jumperRender';
import { jumperShape, normAngle, vectorAngle, type JumperRoute } from '../../editor/geometry/jumperPath';

const ROUTES: { id: JumperRoute; label: string }[] = [
  { id: 'orthogonal', label: 'Orthogonal' },
  { id: 'angled', label: 'Angled' },
  { id: 'curve', label: 'Free curve' },
];
const ANGLE_PRESETS = [0, 30, 45, 60, 90];

/**
 * E / double-click on a wire (or E with several wires selected): wire properties.
 * Colour for any wire; style Schematic / Jumper, and for jumper wires thickness, corner radius
 * the start / end connectors, routing (orthogonal / angled / free curve) and the start / end
 * connector angles (Auto or Manual), applied to the whole jumper run.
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
  // V2.1.10: the run's connectors follow the Auto rules (until a connector is chosen here).
  const autoRun = style0.jumper && styleTargets(base, wireIds, true).every((id) => base.wires.find((w) => w.id === id)?.autoEnds);
  const endsAuto = autoRun && style.start === style0.start && style.end === style0.end;

  const buildIds = (c: string | undefined, st: WireStyleEdit, colorOn: boolean): { doc: SchematicDoc; ids: string[] | null } => {
    const targets = styleTargets(base, wireIds, st.jumper);
    const d = colorOn ? setWireColor(base, st.jumper || style0.jumper ? targets : wireIds, c) : base;
    if (JSON.stringify(st) === JSON.stringify(style0)) return { doc: d, ids: null };
    return applyWireStyleIds(d, targets, st);
  };
  const build = (c: string | undefined, st: WireStyleEdit, colorOn: boolean) => buildIds(c, st, colorOn).doc;
  // Direction the connector points at each end now (Auto): the starting value for Manual.
  const autoAngle = (key: 'start' | 'end'): number => {
    const set = new Set(wireIds);
    const run = jumperRuns(useEditor.getState().doc.wires).find((r) => r.wires.some((w) => set.has(w.id)));
    if (!run) return 0;
    const sh = jumperShape({ points: run.points, route: run.route ?? 'orthogonal', radius: jumperRadius(run.wires[0]), start: 'none', end: 'none' });
    return Math.round(vectorAngle(key === 'start' ? sh.startDir : sh.endDir));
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
    const { doc: next, ids: edited } = buildIds(c, style, colorOn);
    if (next !== base) {
      commit(next, base);
      // Routing conversions replace segments: keep the edited wire selected.
      if (edited) {
        const s = useEditor.getState();
        const live = new Set(next.wires.map((w) => w.id));
        const kept = s.selection.filter((id) => !base.wires.some((w) => w.id === id) || live.has(id));
        s.setSelection([...new Set([...kept, ...edited])]);
      }
    } else restore();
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

  const angleField = (label: string, key: 'start' | 'end') => {
    const k = key === 'start' ? 'startAngle' : 'endAngle';
    const v = style[k];
    return (
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-slate-600" data-testid={`wire-${key}-angle-row`}>
        <span className="w-24">{label}</span>
        <select
          className="input w-24"
          value={v === undefined ? 'auto' : 'manual'}
          onChange={(e) => previewStyle({ [k]: e.target.value === 'auto' ? undefined : autoAngle(key) })}
          data-testid={`wire-${key}-angle-mode`}
        >
          <option value="auto">Auto</option>
          <option value="manual">Manual</option>
        </select>
        {v !== undefined && (
          <>
            <input
              type="number"
              className="input w-16"
              min={0}
              max={359}
              step={1}
              value={v}
              onChange={(e) => {
                const a = normAngle(Number(e.target.value));
                if (a !== undefined) previewStyle({ [k]: a });
              }}
              data-testid={`wire-${key}-angle`}
            />
            <span>°</span>
            <span className="flex gap-0.5">
              {ANGLE_PRESETS.map((p) => (
                <button
                  key={p}
                  className={`rounded border px-1 text-[11px] ${v === p ? 'border-blue-500 bg-blue-50 text-blue-800' : 'border-slate-200 hover:bg-slate-50'}`}
                  onClick={() => previewStyle({ [k]: p })}
                  data-testid={`wire-${key}-angle-p${p}`}
                >
                  {p}
                </button>
              ))}
            </span>
          </>
        )}
      </div>
    );
  };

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
              <label className="flex items-center gap-2 text-[12px] text-slate-600">
                <span className="w-24">Routing</span>
                <select
                  className="input w-40"
                  value={style.route ?? 'orthogonal'}
                  onChange={(e) => previewStyle({ route: e.target.value as JumperRoute })}
                  data-testid="wire-route"
                >
                  {ROUTES.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>
              {num('Thickness', 'width', MIN_JUMPER_WIDTH, MAX_JUMPER_WIDTH, 0.5, 'wire-width')}
              {num('Corner radius', 'radius', 0, MAX_JUMPER_RADIUS, 1, 'wire-radius')}
              {endSelect('Start connector', 'start')}
              {endSelect('End connector', 'end')}
              {autoRun && (
                <p className="text-[11px] leading-snug text-slate-500" data-testid="wire-ends-auto">
                  {endsAuto
                    ? 'Connectors: Auto, set from what each end touches (VEGO / Zoolark, breadboard). Choosing a connector makes them manual.'
                    : 'Connectors: manual from now on (Auto rules no longer change them).'}
                </p>
              )}
              {angleField('Start angle', 'start')}
              {angleField('End angle', 'end')}
              <p className="text-[11px] leading-snug text-slate-400">
                Start is where the wire was drawn from. Connectors are drawn so their tip (pin, socket, clip jaws) is exactly on the wire end.
                Angle = the direction the connector points into its contact (0° right, 90° up); Auto follows the wire. Angled and curved
                wires keep both ends in place; select one to drag its bend points.
              </p>
            </div>
          )}
        </div>
        <p className="text-[11.5px] leading-snug text-slate-400">Colour and style are cosmetic: they never change connections or junctions.</p>
      </div>
    </Modal>
  );
}
