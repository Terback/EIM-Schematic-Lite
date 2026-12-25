import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useEditor } from '../../store/editorStore';
import { Icon } from '../Icons';
import * as A from '../../editor/actions';
import { newProject, openProject, saveProject } from '../../persistence/projectFiles';
import { THEMES } from '../../editor/renderer/themes';
import type { ThemeId } from '../../types';
import { ColorPicker, WIRE_COLORS } from '../ColorPicker';
import { SHAPE_PRESETS, type ShapePreset } from '../../editor/geometry/shapes';
import { openLtspiceImport } from '../dialogs/LtspiceImportDialog';
import { GraphicsGallery } from './GraphicsGallery';
import { InsertTable } from './InsertTable';
import { openBom } from '../../editor/bom/bomActions';
import { SimToolbar } from '../../sim/ui/SimToolbar';
import { openCompare, useCompare } from '../../sim/ui/compareUi';
import { BRAND_BY, COMPANY_URL, PRODUCT_NAME, PRODUCT_STAGE, TAGLINE } from '../../brand';
import { UI_SCALE_LABELS, UI_SCALES, useUiScale } from '../../ui/scale';
import { useWorkspace } from '../../ui/workspace';
import { RecordControl } from '../../recorder/RecorderUi';

/** v0.9.6: a small list / table glyph for Component List (BOM). */
/** v0.9.6: a 3 × 3 grid glyph for Insert Table. */
const TableIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
    <rect x="2" y="2.5" width="12" height="11" rx="1.2" />
    <path d="M2 6.2h12M2 9.8h12M6 2.5v11M10 2.5v11" />
  </svg>
);

const BomIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
    <rect x="2" y="2.5" width="12" height="11" rx="1.2" />
    <path d="M2 6h12M6 6v7.5" />
  </svg>
);

function ToolButton({
  title,
  shortcut,
  active,
  disabled,
  onClick,
  children,
  testId,
}: {
  title: string;
  shortcut?: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <button
      title={shortcut ? `${title} (${shortcut})` : title}
      aria-label={title}
      aria-pressed={active}
      data-testid={testId}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-8 w-[30px] shrink-0 items-center justify-center rounded-md transition-colors disabled:opacity-35 @min-[1000px]:h-[38px] @min-[1000px]:w-[34px] @min-[1180px]:w-[38px] @min-[1000px]:[&>svg]:scale-[1.18] ${
        active ? 'bg-blue-100 text-blue-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
      }`}
    >
      {children}
    </button>
  );
}

const Sep = () => <div className="mx-0.5 h-5 w-px shrink-0 @min-[1180px]:mx-1 bg-slate-200 @min-[1000px]:mx-1.5 @min-[1000px]:h-6" />;

/** Active colour for newly drawn wires (W is unchanged; the preview uses this colour). */
function WireColorControl() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const wireColor = useEditor((s) => s.wireColor);
  const setWireColor = useEditor((s) => s.setWireColor);
  const jumper = useEditor((s) => s.jumperWires);
  const wireType = useEditor((s) => s.wireType);
  const setWireType = useEditor((s) => s.setWireType);
  const route = useEditor((s) => s.jumperRoute);
  const setRoute = useEditor((s) => s.setJumperRoute);
  const angleSnap = useEditor((s) => s.angleSnap);
  const setAngleSnap = useEditor((s) => s.setAngleSnap);
  const mode = useEditor((s) => s.jumperMode);
  const setMode = useEditor((s) => s.setJumperMode);
  const ends = useEditor((s) => s.jumperEnds);
  const setEnds = useEditor((s) => s.setJumperEnds);
  const themeWire = THEMES[useEditor((s) => s.settings.theme)].wire;

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc, true);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc, true);
    };
  }, [open]);

  const label = wireColor ? (WIRE_COLORS.find(([, h]) => h === wireColor)?.[0] ?? wireColor) : 'Default theme';
  return (
    <div className="relative" ref={ref}>
      <button
        title={`New wires: ${wireType === 'auto' ? 'automatic type (jumper from breadboard objects, schematic otherwise); ' : ''}${jumper ? `jumper wire (${route === 'curve' ? 'free curve' : route}, ${mode === 'continuous' ? 'continuous drawing' : 'quick connect'})` : 'schematic wire'}, ${label}`}
        aria-label="New wire colour"
        data-testid="wire-color-btn"
        onClick={() => setOpen((o) => !o)}
        className={`flex h-8 w-5 shrink-0 items-center justify-center rounded-md @min-[1000px]:h-[38px] @min-[1000px]:w-6 ${open ? 'bg-blue-100' : 'hover:bg-slate-100'}`}
      >
        <span
          className={`block h-3.5 w-3.5 rounded-full @min-[1000px]:h-4 @min-[1000px]:w-4 ${jumper ? 'border-[3px] border-slate-700' : 'border border-slate-400'}`}
          data-jumper={jumper ? '1' : ''}
          style={{ background: wireColor ?? themeWire }}
          data-testid="wire-color-swatch"
          data-color={wireColor ?? ''}
        />
      </button>
      {open && (
        <div className="absolute left-0 top-[calc(100%+6px)] z-40 w-[300px] rounded-lg border border-slate-200 bg-white p-2.5 shadow-xl" data-testid="wire-color-menu">
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">New wire style</div>
          <div className="mb-1 grid grid-cols-3 gap-1" data-testid="wire-style">
            {(
              [
                ['auto', 'Auto', 'Jumper wire from breadboard holes, physical parts, Board Views, modules and instrument terminals; schematic wire from symbols, Block Diagrams, wires and junctions'],
                ['schematic', 'Schematic', 'Always schematic wires'],
                ['jumper', 'Jumper', 'Always jumper wires'],
              ] as const
            ).map(([id, name, tip]) => (
              <button
                key={id}
                title={tip}
                className={`rounded-md border px-2 py-1 text-[12px] ${wireType === id ? 'border-blue-500 bg-blue-50 text-blue-800' : 'border-slate-200 hover:bg-slate-50'}`}
                onClick={() => setWireType(id)}
                data-testid={`wire-style-${id}`}
              >
                {name}
              </button>
            ))}
          </div>
          <p className="mb-2.5 text-[11px] leading-snug text-slate-500" data-testid="wire-style-note">
            {wireType === 'auto'
              ? 'Auto: decided by where the wire starts (breadboard objects → jumper wire; symbols, Block Diagrams → schematic wire).'
              : wireType === 'jumper'
                ? 'Every new wire is a jumper wire.'
                : 'Every new wire is a schematic wire.'}
          </p>
          {wireType !== 'schematic' && (
            <div className="mb-2.5" data-testid="jumper-route">
              <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Jumper routing</div>
              <div className="grid grid-cols-3 gap-1">
                {([['orthogonal', 'Orthogonal'], ['angled', 'Angled'], ['curve', 'Free curve']] as const).map(([id, name]) => (
                  <button
                    key={id}
                    className={`rounded-md border px-1.5 py-1 text-[12px] ${route === id ? 'border-blue-500 bg-blue-50 text-blue-800' : 'border-slate-200 hover:bg-slate-50'}`}
                    onClick={() => setRoute(id)}
                    data-testid={`jumper-route-${id}`}
                  >
                    {name}
                  </button>
                ))}
              </div>
              {route !== 'orthogonal' && (
                <label className="mt-1.5 flex items-center gap-1.5 text-[12px] text-slate-600">
                  <input type="checkbox" checked={angleSnap} onChange={(e) => setAngleSnap(e.target.checked)} data-testid="jumper-angle-snap" />
                  Snap legs to 15° steps (30°, 45°, 60° …)
                </label>
              )}
              <div className="mb-1 mt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Drawing</div>
              <div className="grid grid-cols-2 gap-1" data-testid="jumper-mode">
                {([['quick', 'Quick connect', 'Clicking a pin, hole or wire finishes the wire'], ['continuous', 'Continuous', 'Click to add bends anywhere; double-click or Enter to finish']] as const).map(([id, name, tip]) => (
                  <button
                    key={id}
                    title={tip}
                    className={`rounded-md border px-1.5 py-1 text-[12px] ${mode === id ? 'border-blue-500 bg-blue-50 text-blue-800' : 'border-slate-200 hover:bg-slate-50'}`}
                    onClick={() => setMode(id)}
                    data-testid={`jumper-mode-${id}`}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <div className="mb-1 mt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Connectors</div>
              <div className="grid grid-cols-2 gap-1" data-testid="jumper-ends">
                {(
                  [
                    ['auto', 'Auto', 'Chosen per end from what it touches, in either drawing direction: VEGO or Zoolark end: female Dupont. Breadboard end: alligator clip to VEGO, male Dupont to Zoolark or another breadboard hole. Set when the wire is connected; press E on a wire to choose its connectors yourself.'],
                    ['none', 'None', 'New jumper wires have no connector ends (press E on a wire to add them)'],
                  ] as const
                ).map(([id, name, tip]) => (
                  <button
                    key={id}
                    title={tip}
                    className={`rounded-md border px-1.5 py-1 text-[12px] ${ends === id ? 'border-blue-500 bg-blue-50 text-blue-800' : 'border-slate-200 hover:bg-slate-50'}`}
                    onClick={() => setEnds(id)}
                    data-testid={`jumper-ends-${id}`}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">New wire colour</div>
          <ColorPicker value={wireColor} onChange={setWireColor} presets={WIRE_COLORS} noneLabel="Default theme" testId="draw-colors" />
          <p className="mt-1.5 text-[11px] leading-snug text-slate-500">Used for wires you draw next (W). Jumper wires are thick, rounded breadboard wires; angled and free-curve jumpers are one wire through the points you click. Press E on a wire to change it.</p>
        </div>
      )}
    </div>
  );
}

/** Small line icon for each shape preset (16×16). */
function ShapeIcon({ preset }: { preset: ShapePreset }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const head = (x: number, y: number, dir: 1 | -1) => <path d={`M${x - 4 * dir} ${y - 3} L${x} ${y} L${x - 4 * dir} ${y + 3}`} {...p} />;
  let body: ReactNode;
  switch (preset) {
    case 'rect':
      body = <rect x={2} y={4} width={12} height={8} {...p} />;
      break;
    case 'roundrect':
      body = <rect x={2} y={4} width={12} height={8} rx={3} {...p} />;
      break;
    case 'ellipse':
      body = <ellipse cx={8} cy={8} rx={6.5} ry={4.5} {...p} />;
      break;
    case 'circle':
      body = <circle cx={8} cy={8} r={5.5} {...p} />;
      break;
    case 'line':
      body = <line x1={2} y1={12} x2={14} y2={4} {...p} />;
      break;
    case 'arrow':
      body = (
        <>
          <line x1={2} y1={8} x2={14} y2={8} {...p} />
          {head(14, 8, 1)}
        </>
      );
      break;
    case 'double-arrow':
      body = (
        <>
          <line x1={2} y1={8} x2={14} y2={8} {...p} />
          {head(14, 8, 1)}
          {head(2, 8, -1)}
        </>
      );
      break;
    case 'textbox':
      body = (
        <>
          <rect x={1.5} y={3} width={13} height={10} rx={1.5} {...p} strokeDasharray="2 1.5" />
          <path d="M5 6h6M8 6v5" {...p} />
        </>
      );
      break;
  }
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden>
      {body}
    </svg>
  );
}

/** "fx" icon for Math Equation (16×16). */
function FxIcon() {
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 3.2C5.6 2.6 4.6 3.4 4.4 5L3.3 12.6C3.1 14 2.2 14.4 1.2 13.9M2.4 6.6h3.8" />
      <path d="M8.6 7.2l5 5.4M13.6 7.2l-5 5.4" />
    </svg>
  );
}

/** Shapes dropdown: pick a shape, then drag on the canvas to draw it. */
/** Toolbar icon of the Graphics & Icons gallery: a numbered marker beside a star. */
function GraphicsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
      <circle cx="5" cy="5.5" r="3.6" />
      <path d="M4.3 4.4 5.3 3.8V7.3" strokeLinecap="round" />
      <path d="m11.5 7.8 1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.3-2.3 1.3.4-2.6-1.9-1.8 2.6-.4z" />
    </svg>
  );
}

function ShapesMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const tool = useEditor((s) => s.tool);
  const current = tool.kind === 'shape' ? tool.preset : null;

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc, true);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc, true);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <ToolButton title="Shapes" active={open || !!current} onClick={() => setOpen((o) => !o)} testId="shapes-menu">
        <ShapeIcon preset={current ?? 'rect'} />
      </ToolButton>
      {open && (
        <div className="absolute left-0 top-[calc(100%+6px)] z-40 w-52 rounded-lg border border-slate-200 bg-white p-1.5 shadow-xl" role="menu">
          <div className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Shapes</div>
          {SHAPE_PRESETS.map((s) => (
            <button
              key={s.id}
              role="menuitem"
              data-testid={`shape-${s.id}`}
              className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] hover:bg-slate-100 ${
                current === s.id ? 'font-semibold text-blue-700' : 'text-slate-700'
              }`}
              onClick={() => {
                setOpen(false);
                A.startShapeTool(s.id);
              }}
            >
              <span className="text-slate-500">
                <ShapeIcon preset={s.id} />
              </span>
              {s.label}
            </button>
          ))}
          <div className="my-1 border-t border-slate-100" />
          <button
            role="menuitem"
            data-testid="shape-equation"
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] text-slate-700 hover:bg-slate-100"
            onClick={() => {
              setOpen(false);
              A.startEquation();
            }}
          >
            <span className="text-slate-500">
              <FxIcon />
            </span>
            Math Equation
          </button>
          <p className="px-2 pb-1 pt-1.5 text-[11px] leading-snug text-slate-500">Drag on the canvas to draw. Shift keeps squares, circles and 45° lines.</p>
        </div>
      )}
    </div>
  );
}

/**
 * V2.0.1 Interface Scale: the size of the whole interface (never the drawing: Canvas Zoom stays
 * separate). A browser preference, never stored in projects.
 */
function InterfaceScaleSection() {
  const user = useUiScale((s) => s.user);
  const setUser = useUiScale((s) => s.setUser);
  return (
    <div className="px-2 pb-1.5 pt-1" data-testid="ui-scale">
      <div className="flex items-baseline justify-between pb-1">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Interface Scale</span>
        <span className="text-[12px] text-slate-500" data-testid="ui-scale-current">
          {Math.round(user * 100)}%{UI_SCALE_LABELS[user] ? ` ${UI_SCALE_LABELS[user]}` : ''}
        </span>
      </div>
      <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Interface Scale">
        {UI_SCALES.map((s) => (
          <button
            key={s}
            role="radio"
            aria-checked={user === s}
            title={`${Math.round(s * 100)}%${UI_SCALE_LABELS[s] ? ` (${UI_SCALE_LABELS[s]})` : ''}`}
            className={`rounded border px-1 py-1 text-[12px] tabular-nums ${user === s ? 'border-blue-500 bg-blue-50 font-semibold text-blue-700' : 'border-slate-200 text-slate-700 hover:bg-slate-100'}`}
            onClick={() => setUser(s)}
            data-testid={`ui-scale-${Math.round(s * 100)}`}
          >
            {Math.round(s * 100)}%
          </button>
        ))}
      </div>
      <button
        className="mt-1 w-full rounded px-1 py-1 text-left text-[12.5px] text-slate-600 hover:bg-slate-100 disabled:opacity-40"
        disabled={user === 1}
        onClick={() => setUser(1)}
        data-testid="ui-scale-reset"
      >
        Reset to Default (100%)
      </button>
    </div>
  );
}

function MoreMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const theme = useEditor((s) => s.settings.theme);
  const setSettings = useEditor((s) => s.setSettings);
  const setDialog = useEditor((s) => s.setDialog);
  const connectionsOpen = useEditor((s) => s.connectionsOpen);
  const setConnectionsOpen = useEditor((s) => s.setConnectionsOpen);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);

  const item = (label: string, icon: ReactNode, fn: () => void, testId?: string) => (
    <button
      data-testid={testId}
      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] text-slate-700 hover:bg-slate-100"
      onClick={() => {
        setOpen(false);
        fn();
      }}
    >
      <span className="text-slate-500">{icon}</span>
      {label}
    </button>
  );

  return (
    <div className="relative" ref={ref}>
      <ToolButton title="More" onClick={() => setOpen((o) => !o)} active={open} testId="more-menu">
        <Icon.More />
      </ToolButton>
      {open && (
        <div className="absolute right-0 top-[calc(100%+6px)] z-40 max-h-[calc(100vh/var(--ui,1)_-_72px)] w-64 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1.5 shadow-xl" data-testid="more-panel">
          <div className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Theme</div>
          {(Object.keys(THEMES) as ThemeId[]).map((id) => (
            <button
              key={id}
              className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] hover:bg-slate-100 ${
                theme === id ? 'font-semibold text-blue-700' : 'text-slate-700'
              }`}
              onClick={() => setSettings({ theme: id })}
            >
              <span className="flex gap-0.5">
                <span className="h-3 w-3 rounded-sm border border-slate-200" style={{ background: THEMES[id].symbol }} />
                <span className="h-3 w-3 rounded-sm border border-slate-200" style={{ background: THEMES[id].wire }} />
              </span>
              {THEMES[id].name}
            </button>
          ))}
          <div className="my-1 h-px bg-slate-200" />
          {item('Reference image…', <Icon.Image />, () => setDialog({ type: 'refimage' }))}
          {item('IC / module generator…', <Icon.Chip />, () => setDialog({ type: 'ic' }))}
          {item('Component List (BOM)…', <BomIcon />, () => openBom(), 'more-bom')}
          {item('Check connections', <Icon.Chip />, () => {
            useCompare.getState().setOpen(false);
            setConnectionsOpen(!connectionsOpen);
          }, 'more-connections')}
          {item('Compare schematic ↔ breadboard', <Icon.Chip />, () => (useCompare.getState().open ? useCompare.getState().setOpen(false) : openCompare()), 'more-compare')}
          {item('Examples…', <Icon.Open />, () => setDialog({ type: 'examples' }), 'more-examples')}
          {item('Experiments…', <Icon.Open />, () => setDialog({ type: 'experiments' }), 'more-experiments')}
          {item('Import SVG symbol…', <Icon.Upload />, () => setDialog({ type: 'import-svg' }))}
          <div className="my-1 h-px bg-slate-200" />
          {item('Save as…', <Icon.Save />, () => void saveProject(true))}
          {item('Import LTspice (.asc)…', <Icon.Open />, () => void openLtspiceImport(), 'import-ltspice')}
          {item('Keyboard shortcuts', <Icon.Keyboard />, () => setDialog({ type: 'help' }))}
          <div className="my-1 h-px bg-slate-200" />
          <InterfaceScaleSection />
          {item('Reset Workspace Layout', <Icon.Grid />, () => {
            useWorkspace.getState().resetAll();
            useEditor.getState().showToast('Workspace layout reset (panel sizes)');
          }, 'reset-workspace')}
        </div>
      )}
    </div>
  );
}

export function Toolbar() {
  const tool = useEditor((s) => s.tool);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const gridVisible = useEditor((s) => s.settings.gridVisible);
  const setSettings = useEditor((s) => s.setSettings);
  const setDialog = useEditor((s) => s.setDialog);
  const setTool = useEditor((s) => s.setTool);
  const fileName = useEditor((s) => s.fileName);
  const dirty = useEditor((s) => s.dirty);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);

  return (
    // V2.0.1: when the toolbar does not fit (large Interface Scale on a smaller window) it wraps
    // onto a second row instead of hiding controls; the file name takes only the room left over.
    <header className="flex min-h-11 shrink-0 flex-wrap items-center border-b border-slate-200 bg-white px-2 @min-[1000px]:min-h-12" data-testid="toolbar">
      <div
        className="relative mr-2 flex shrink-0 items-center gap-2 pl-1 @min-[1000px]:mr-3"
        title={`${PRODUCT_NAME} ${BRAND_BY}${PRODUCT_STAGE ? ` (${PRODUCT_STAGE})` : ''}: ${TAGLINE}`}
        data-testid="brand"
      >
        {/* The logo and name open the EIM Technology website in a new tab. The link covers the
            whole block (the Beta badge is its own button, raised above it), so the layout is unchanged. */}
        <a
          href={COMPANY_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="absolute inset-0 z-0 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
          aria-label="EIM Technology website (opens in a new tab)"
          title="Visit eimtechnology.com (opens in a new tab)"
          data-testid="brand-link"
        />
        <img src={`${import.meta.env.BASE_URL}logoOnly.svg`} alt="EIM Technology" className="h-6 w-6 object-contain @min-[1000px]:h-7 @min-[1000px]:w-7" />
        {/* Name over the attribution; it stays on narrow screens (it is short), only the badge text shrinks. */}
        <div className="flex flex-col justify-center leading-none">
          <div className="flex items-center gap-1.5">
            <span className="whitespace-nowrap text-[14px] font-bold tracking-tight text-slate-800 @min-[1180px]:text-[16px]" data-testid="brand-name">
              {PRODUCT_NAME}
            </span>
            {PRODUCT_STAGE && (
              <button
                className="relative z-10 rounded border border-amber-300 bg-amber-50 px-1 py-px text-[9px] font-semibold uppercase leading-none tracking-wide text-amber-700 hover:bg-amber-100 @min-[1180px]:text-[10px]"
                data-testid="beta-badge"
                title={`About this ${PRODUCT_STAGE.toLowerCase()} version`}
                onClick={() => setDialog({ type: 'help' })}
              >
                {PRODUCT_STAGE}
              </button>
            )}
          </div>
          <span className="mt-[3px] whitespace-nowrap text-[10px] font-medium text-slate-500 @min-[1180px]:text-[11px]" data-testid="brand-by">
            {BRAND_BY}
          </span>
        </div>
      </div>
      <ToolButton title="New project" shortcut="Ctrl+N" onClick={newProject}>
        <Icon.New />
      </ToolButton>
      <ToolButton title="Open project" shortcut="Ctrl+O" onClick={() => void openProject()}>
        <Icon.Open />
      </ToolButton>
      <ToolButton title="Save project" shortcut="Ctrl+S" onClick={() => void saveProject()} testId="save">
        <Icon.Save />
      </ToolButton>
      <Sep />
      <ToolButton title="Undo" shortcut="Ctrl+Z" disabled={!canUndo} onClick={undo} testId="undo">
        <Icon.Undo />
      </ToolButton>
      <ToolButton title="Redo" shortcut="Ctrl+Y" disabled={!canRedo} onClick={redo} testId="redo">
        <Icon.Redo />
      </ToolButton>
      <Sep />
      <ToolButton title="Select" shortcut="Esc" active={tool.kind === 'select' || tool.kind === 'move'} onClick={A.setSelectTool}>
        <Icon.Select />
      </ToolButton>
      <ToolButton
        title="Wire"
        shortcut="W"
        active={tool.kind === 'wire'}
        onClick={() => {
          A.setSelectTool();
          setTool({ kind: 'wire', points: [], horizontalFirst: null });
        }}
      >
        <Icon.Wire />
      </ToolButton>
      <WireColorControl />
      <ToolButton
        title="Text"
        shortcut="T"
        active={tool.kind === 'text'}
        onClick={() => {
          A.setSelectTool();
          setTool({ kind: 'text', textKind: 'text' });
        }}
      >
        <Icon.Text />
      </ToolButton>
      <ShapesMenu />
      <GraphicsGallery
        button={({ open, toggle }) => (
          <ToolButton title="Graphics & Icons (step markers, arrows, highlights, callouts, icons)" active={open || tool.kind === 'graphic'} onClick={toggle} testId="graphics-btn">
            <GraphicsIcon />
          </ToolButton>
        )}
      />
      <InsertTable
        button={({ open, toggle }) => (
          <ToolButton title="Insert Table" active={open} onClick={toggle} testId="table-insert-btn">
            <TableIcon />
          </ToolButton>
        )}
      />
      <ToolButton title="Add component" shortcut="A" onClick={() => setDialog({ type: 'add' })}>
        <Icon.Plus />
      </ToolButton>
      <Sep />
      <ToolButton title="Toggle grid" active={gridVisible} onClick={() => setSettings({ gridVisible: !gridVisible })}>
        <Icon.Grid />
      </ToolButton>
      <ToolButton title="Fit to view" shortcut="Home" onClick={A.fitAll}>
        <Icon.Fit />
      </ToolButton>
      <Sep />
      <SimToolbar />

      <div className="min-w-0 flex-1 basis-0 truncate px-2 text-center text-[12.5px] text-slate-500 @min-[1180px]:px-4" title={fileName ?? 'Untitled'}>
        {fileName ?? 'Untitled'}
        {dirty && <span className="ml-1 text-slate-400">•</span>}
      </div>

      <MoreMenu />
      <RecordControl />
      <button
        className="ml-1 flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium text-blue-700 hover:bg-blue-50 @min-[1000px]:h-[38px]"
        onClick={() => setDialog({ type: 'share' })}
        data-testid="share"
        title="Share a link to this project, or embed it in a page"
        aria-label="Share"
      >
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="12" cy="3.5" r="2" />
          <circle cx="4" cy="8" r="2" />
          <circle cx="12" cy="12.5" r="2" />
          <path d="M5.8 7l4.4-2.5M5.8 9l4.4 2.5" />
        </svg>
        {/* Labels give way below 1280 px so the whole toolbar fits small laptop screens. */}
        <span className="hidden @min-[1280px]:inline">Share</span>
      </button>
      <button className="btn-primary ml-2 shrink-0 @min-[1000px]:px-3.5 @min-[1000px]:py-2" onClick={() => setDialog({ type: 'export' })} data-testid="export" title="Export (Ctrl+E)" aria-label="Export">
        <Icon.Export />
        <span className="hidden @min-[1280px]:inline">Export</span>
      </button>
    </header>
  );
}
