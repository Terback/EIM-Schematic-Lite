import { useEffect, useRef, useState } from 'react';
import { useEditor } from '../../store/editorStore';

export const GRID_PRESETS = [5, 10, 20, 25, 50];

/**
 * Status-bar grid control: show/hide, snap, spacing, style and opacity. Display and snapping
 * are independent. Pins and wires still snap to each other with grid snap off.
 */
export function GridSettings() {
  const settings = useEditor((s) => s.settings);
  const setSettings = useEditor((s) => s.setSettings);
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(String(settings.gridSize));
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => setCustom(String(settings.gridSize)), [settings.gridSize]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const applyCustom = () => {
    const v = Number(custom);
    if (Number.isFinite(v) && v >= 1 && v <= 100) setSettings({ gridSize: Math.round(v * 100) / 100 });
    else setCustom(String(settings.gridSize));
  };

  const chip = (active: boolean) =>
    `rounded px-2 py-0.5 tabular-nums ${active ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`;

  return (
    <div className="relative" ref={ref}>
      <button
        className="rounded px-1.5 py-0.5 hover:bg-slate-100"
        onClick={() => setOpen((v) => !v)}
        title="Grid settings"
        data-testid="grid-settings-btn"
      >
        Grid {settings.gridSize}
        {!settings.gridVisible && <span className="text-slate-400"> (hidden)</span>} ▾
      </button>
      {open && (
        <div
          className="absolute bottom-full left-0 z-40 mb-1.5 w-64 rounded-lg border border-slate-200 bg-white p-3 text-[12px] text-slate-700 shadow-lg"
          data-testid="grid-settings"
        >
          <div className="mb-2 flex flex-col gap-1.5">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={settings.gridVisible} onChange={(e) => setSettings({ gridVisible: e.target.checked })} data-testid="grid-show" />
              Show grid
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={settings.snap} onChange={(e) => setSettings({ snap: e.target.checked })} data-testid="grid-snap" />
              Snap to grid
            </label>
          </div>
          <div className="label">Spacing</div>
          <div className="mb-2 flex flex-wrap items-center gap-1">
            {GRID_PRESETS.map((g) => (
              <button key={g} className={chip(settings.gridSize === g)} onClick={() => setSettings({ gridSize: g })}>
                {g}
              </button>
            ))}
            <input
              className="input ml-1 w-14 px-1.5 py-0.5"
              type="number"
              min={1}
              max={100}
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              onBlur={applyCustom}
              onKeyDown={(e) => e.key === 'Enter' && applyCustom()}
              title="Custom spacing (1–100)"
              aria-label="Custom grid spacing"
            />
          </div>
          <div className="label">Style</div>
          <div className="mb-2 flex gap-1">
            <button className={chip(settings.gridStyle !== 'lines')} onClick={() => setSettings({ gridStyle: 'dots' })}>
              Dots
            </button>
            <button className={chip(settings.gridStyle === 'lines')} onClick={() => setSettings({ gridStyle: 'lines' })}>
              Lines
            </button>
          </div>
          <div className="label">Opacity</div>
          <input
            type="range"
            min={10}
            max={100}
            step={5}
            value={Math.round((settings.gridOpacity ?? 1) * 100)}
            onChange={(e) => setSettings({ gridOpacity: Number(e.target.value) / 100 })}
            className="w-full"
            aria-label="Grid opacity"
          />
          <p className="mt-2 text-[11px] leading-snug text-slate-500">
            Pins and wires still snap to each other with grid snap off. Changing the spacing never moves existing objects.
          </p>
        </div>
      )}
    </div>
  );
}
