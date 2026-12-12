import { useState } from 'react';
import { useEditor } from '../../store/editorStore';
import { updateComponent } from '../../editor/tools/docOps';
import { isIcSymbol } from '../../library/custom/icGenerator';
import { Modal } from './Modal';

/** Preset colours for colourable symbols (LEDs). */
export const PRESET_COLORS: [string, string][] = [
  ['Red', '#e53935'],
  ['Green', '#43a047'],
  ['Blue', '#1e88e5'],
  ['Yellow', '#fdd835'],
  ['Orange', '#fb8c00'],
  ['White', '#ffffff'],
  ['Purple', '#8e24aa'],
];

function ColorPicker({ value, onChange }: { value: string | undefined; onChange: (c: string | undefined) => void }) {
  const preset = PRESET_COLORS.find(([, hex]) => hex === value);
  const isCustom = !!value && !preset;
  const swatch = (active: boolean) =>
    `h-6 w-6 rounded-full border ${active ? 'ring-2 ring-blue-500 ring-offset-1' : ''} border-slate-400`;
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="led-colors">
      <button
        type="button"
        className={`${swatch(!value)} bg-white text-[10px] text-slate-500`}
        onClick={() => onChange(undefined)}
        title="None / monochrome"
        aria-label="None"
      >
        ∅
      </button>
      {PRESET_COLORS.map(([label, hex]) => (
        <button
          key={hex}
          type="button"
          className={swatch(value === hex)}
          style={{ background: hex }}
          onClick={() => onChange(hex)}
          title={label}
          aria-label={label}
        />
      ))}
      <label className={`flex items-center gap-1 rounded px-1 text-[12px] ${isCustom ? 'bg-blue-50 text-blue-800' : 'text-slate-600'}`} title="Custom colour">
        <input
          type="color"
          className="h-6 w-7 cursor-pointer border-0 bg-transparent p-0"
          value={value ?? '#e53935'}
          onChange={(e) => onChange(e.target.value.toLowerCase())}
          aria-label="Custom colour"
        />
        Custom
      </label>
      <span className="ml-1 text-[11.5px] text-slate-500">{value ? (preset ? preset[0] : value) : 'None'}</span>
    </div>
  );
}

/** E / double-click: compact component property editor. */
export function PropertiesDialog({ id }: { id: string }) {
  const commit = useEditor((s) => s.commit);
  const setDocTransient = useEditor((s) => s.setDocTransient);
  const setDialog = useEditor((s) => s.setDialog);
  const getSym = useEditor((s) => s.getSym);
  // The document as it was when the dialog opened: colour changes preview live on top of it.
  const [doc] = useState(() => useEditor.getState().doc);
  const c = doc.components.find((x) => x.id === id);
  const [ref, setRef] = useState(c?.ref ?? '');
  const [value, setValue] = useState(c?.value ?? '');
  const [name, setName] = useState(c?.name ?? '');
  const [showRef, setShowRef] = useState(c?.showRef ?? true);
  const [showValue, setShowValue] = useState(c?.showValue ?? true);
  const [resetLabels, setResetLabels] = useState(false);
  const [color, setColorState] = useState<string | undefined>(c?.color);
  if (!c) return null;
  const sym = getSym(c.symbolId);
  const restore = () => {
    if (useEditor.getState().doc !== doc) setDocTransient(doc);
  };
  const close = () => {
    restore();
    setDialog(null);
  };
  const setColor = (v: string | undefined) => {
    setColorState(v);
    setDocTransient(updateComponent(doc, id, { color: v }));
  };
  const commitPatch = (patch: Partial<typeof c>) => {
    const changed = Object.entries(patch).some(([k, v]) => c[k as keyof typeof c] !== v);
    if (changed) commit(updateComponent(doc, id, patch), doc);
    else restore();
  };
  const hasCustomLabels = !!(c.refPos || c.valuePos);

  const buildPatch = () => ({
    ref: ref.trim(),
    value,
    name: name.trim() || sym.name,
    showRef,
    showValue,
    ...(sym.colorBody ? { color } : {}),
    ...(resetLabels ? { refPos: undefined, valuePos: undefined } : {}),
  });

  /** Apply pending field edits, then open the pin editor for this IC. */
  const editPins = () => {
    commitPatch(buildPatch());
    setDialog({ type: 'ic', componentId: id });
  };

  const apply = () => {
    commitPatch(buildPatch());
    setDialog(null);
  };

  const duplicateRef = ref.trim() && doc.components.some((o) => o.id !== id && o.ref === ref.trim() && !sym.isPower);

  return (
    <Modal
      title={`Properties — ${c.ref || sym.name}`}
      onClose={close}
      width={380}
      footer={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn-primary" onClick={apply} data-testid="props-ok">
            OK
          </button>
        </>
      }
    >
      <form
        className="grid grid-cols-[1fr_auto] items-end gap-x-3 gap-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <div>
          <label className="label">Reference</label>
          <input className="input" value={ref} onChange={(e) => setRef(e.target.value)} data-testid="props-ref" />
        </div>
        <label className="flex items-center gap-1.5 pb-2 text-[12px] text-slate-600">
          <input type="checkbox" checked={showRef} onChange={(e) => setShowRef(e.target.checked)} /> Show
        </label>
        <div>
          <label className="label">Value</label>
          <input
            className="input"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoFocus
            onFocus={(e) => e.target.select()}
            data-testid="props-value"
          />
        </div>
        <label className="flex items-center gap-1.5 pb-2 text-[12px] text-slate-600">
          <input type="checkbox" checked={showValue} onChange={(e) => setShowValue(e.target.checked)} /> Show
        </label>
        <div className="col-span-2">
          <label className="label">Component name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        {sym.colorBody && (
          <div className="col-span-2">
            <label className="label">LED colour</label>
            <ColorPicker value={color} onChange={setColor} />
          </div>
        )}
        {isIcSymbol(sym) && (
          <div className="col-span-2 flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 text-[12px] text-slate-600">
            <span>{sym.pins.length} pins</span>
            <button type="button" className="btn" onClick={editPins} data-testid="props-edit-pins">
              Edit pins…
            </button>
          </div>
        )}
        {duplicateRef &&<p className="col-span-2 -mt-1 text-[11.5px] text-amber-700">Another component already uses {ref.trim()}.</p>}
        <div className="col-span-2 flex items-center justify-between text-[11.5px] text-slate-500">
          <span>Tip: drag a label on the canvas to reposition it.</span>
          {hasCustomLabels && (
            <label className="flex items-center gap-1.5 text-slate-600">
              <input type="checkbox" checked={resetLabels} onChange={(e) => setResetLabels(e.target.checked)} /> Reset label positions
            </label>
          )}
        </div>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
