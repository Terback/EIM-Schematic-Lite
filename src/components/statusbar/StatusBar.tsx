import { useEditor } from '../../store/editorStore';
import { toolLabel } from '../../editor/actions';
import type { ToolState } from '../../store/editorStore';
import type { Hit } from '../../editor/geometry/hitTest';
import { GridSettings } from './GridSettings';
import { NetChip } from '../../sim/ui/NetChip';
import { SimChip } from '../../sim/ui/SimChip';
import { MAX_BEND_POINTS, isFlexible } from '../../editor/geometry/jumperPath';

type Hint = [string, string];

function hintsFor(tool: ToolState, hover: Hit | null, hasSelection: boolean, bending = false, continuous = false, table = false): Hint[] {
  if (continuous && tool.kind === 'wire') {
    return tool.points.length
      ? [['Click', 'add bend'], ['Dbl-click / Enter', 'finish'], ['Backspace', 'remove bend'], ['Esc', 'cancel']]
      : [['Click', 'start jumper'], ['Esc', 'exit wire tool']];
  }
  switch (tool.kind) {
    case 'place':
      return [['Click', 'place'], ['R', 'rotate'], ['X/Y', 'mirror'], ['Esc', 'done']];
    case 'wire':
      return tool.points.length
        ? [['Click', 'corner'], ['Click pin', 'finish'], ['Dbl-click', 'finish here'], ['/', 'flip elbow'], ['Esc', 'end wire']]
        : [['Click', 'start wire'], ['Esc', 'exit wire tool']];
    case 'move':
      return [['Click', 'confirm'], ['R', 'rotate'], ['X/Y', 'mirror'], ['Esc', 'cancel']];
    case 'text':
      return [['Click', 'place text'], ['Esc', 'cancel']];
    case 'graphic':
      return [['Click', 'place'], ['E', 'edit after placing'], ['Esc', 'done']];
    case 'shape':
      return [['Drag', 'draw shape'], ['Shift', 'square / 45°'], ['Esc', 'cancel']];
    case 'resize':
      return [['Release', 'finish resize'], ['Esc', 'cancel']];
    case 'rotate':
      return [['Release', 'finish rotation'], ['Shift', '15° steps'], ['Esc', 'cancel']];
    case 'tableCol':
      return [['Release', 'set column width'], ['Esc', 'cancel']];
    case 'bend':
      return [['Release', 'place bend point'], ['Alt', 'off grid'], ['Esc', 'cancel']];
    case 'crop':
      return [['Drag', 'crop edges / move'], ['Enter', 'apply crop'], ['Dbl-click', 'apply'], ['Esc', 'cancel']];
    case 'region':
      return [['Drag', 'draw / move / resize region'], ['Enter', 'use region'], ['Esc', 'cancel']];
    case 'leads':
      return tool.drag
        ? [['Release', 'place lead tip (snaps to a hole)'], ['Alt', 'off grid'], ['Esc', 'cancel']]
        : [['Drag ▫', 'move a lead tip'], ['B / Esc', 'done']];
    case 'probe':
      return [['Click wire / pin', 'voltage probe'], ['Click part', 'current probe'], ['Click probe target', 'remove'], ['Esc', 'done']];
  }
  if (hover?.type === 'noconnect' && !hasSelection) {
    return [['X', 'remove marker'], ['Del', 'delete']];
  }
  if (hover?.type === 'shape' && !hasSelection) {
    return [['E', 'style'], ['Right-click', 'order'], ['R', 'rotate'], ['M', 'move'], ['Del', 'delete'], ['Ctrl+D', 'duplicate']];
  }
  if (table && tool.kind === 'select') {
    return [['Dbl-click', 'edit cell'], ['Drag ▮', 'column width'], ['Right-click', 'rows / columns'], ['E', 'table properties'], ['Del', 'delete']];
  }
  if (bending && tool.kind === 'select') {
    return [['Drag ●', 'bend point'], ['Drag ○', 'add bend'], ['Dbl-click ●', 'remove'], ['E', 'routing / angles'], ['G', 'drag'], ['Del', 'delete']];
  }
  if (hasSelection || (hover && hover.type !== 'refimage')) {
    return [['R', 'rotate'], ['M', 'move'], ['G', 'drag'], ['E', 'edit'], ['X/Y', 'mirror'], ['Del', 'delete'], ['Ctrl+D', 'duplicate']];
  }
  return [['A', 'add'], ['W', 'wire'], ['P', 'power'], ['T', 'text'], ['L', 'label'], ['J', 'junction'], ['Home', 'fit']];
}

export function StatusBar() {
  const tool = useEditor((s) => s.tool);
  const zoom = useEditor((s) => s.view.zoom);
  const settings = useEditor((s) => s.settings);
  const setSettings = useEditor((s) => s.setSettings);
  const cursor = useEditor((s) => s.cursor);
  const hover = useEditor((s) => s.hover);
  const selCount = useEditor((s) => s.selection.length);
  // v0.9.6: one table selected (cell editing, column handles, table commands).
  const table = useEditor((s) => s.selection.length === 1 && (s.doc.shapes ?? []).some((x) => x.id === s.selection[0] && x.type === 'table'));
  // One angled / curve jumper selected: its bend handles are shown.
  const bending = useEditor((s) => {
    if (s.selection.length !== 1) return false;
    const w = s.doc.wires.find((x) => x.id === s.selection[0]);
    return !!w && isFlexible(w);
  });
  // v0.9.4: continuous jumper drawing (bends anywhere, finish with double-click or Enter).
  const wireType = useEditor((s) => s.wireType);
  const jumperWires = useEditor((s) => s.jumperWires);
  const started = tool.kind === 'wire' && tool.points.length > 0;
  // Auto wire type: the type is known only once a wire has started (from its starting anchor).
  const continuous = useEditor((s) => s.jumperMode === 'continuous') && jumperWires && (started || wireType === 'jumper');
  const drawing = continuous && started;
  const wireLabel = (): string => {
    const auto = wireType === 'auto' ? ' · auto' : '';
    if (started) return `${jumperWires ? 'Jumper' : 'Wire'} (${continuous ? 'continuous' : 'drawing'}${auto})`;
    if (wireType === 'auto') return 'Wire (auto type)';
    if (wireType === 'jumper') return continuous ? 'Wire (continuous jumper)' : 'Wire (jumper)';
    return 'Wire';
  };
  const bends = tool.kind === 'wire' ? (tool.steps ?? []).length : 0;
  const flexible = useEditor((s) => s.jumperRoute !== 'orthogonal');

  const toolColor =
    tool.kind === 'select' ? 'bg-slate-100 text-slate-700' : tool.kind === 'move' ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800';

  return (
    <footer className="flex h-8 shrink-0 items-center gap-4 overflow-hidden whitespace-nowrap [&>*:not(:last-child)]:shrink-0 border-t border-slate-200 bg-white px-3 text-[12.5px] text-slate-600 [&_.kbd]:px-1.5 [&_.kbd]:text-[11.5px] [&_.kbd]:leading-[18px]">
      <span className={`rounded px-2 py-0.5 font-semibold ${toolColor}`} data-testid="tool-indicator">
        {tool.kind === 'wire' ? wireLabel() : toolLabel(tool)}
      </span>
      {drawing && (
        <span className="text-blue-700" data-testid="continuous-hint">
          Click to add bends. Double-click or Enter to finish. Esc to cancel.
          <span className="ml-1.5 tabular-nums text-slate-500" data-testid="continuous-bends">
            {flexible ? `${bends} / ${MAX_BEND_POINTS} bends` : `${bends} bends`}
          </span>
        </span>
      )}
      <span className="tabular-nums" title="Zoom">{Math.round(zoom * 100)}%</span>
      <GridSettings />
      <button
        className={`rounded px-1.5 py-0.5 ${settings.snap ? 'text-emerald-700 hover:bg-emerald-50' : 'text-slate-400 hover:bg-slate-100'}`}
        onClick={() => setSettings({ snap: !settings.snap })}
        title="Toggle snap to grid"
      >
        Snap {settings.snap ? 'on' : 'off'}
      </button>
      <span className="w-32 shrink-0 tabular-nums text-slate-400">
        X {cursor.x} Y {cursor.y}
      </span>
      {selCount > 0 && <span className="text-blue-700">{selCount} selected</span>}
      <SimChip />
      <NetChip />
      <div className="ml-auto flex min-w-0 items-center gap-3.5 overflow-hidden whitespace-nowrap">
        {hintsFor(tool, hover, selCount > 0, bending, continuous, table).map(([k, v]) => (
          <span key={k + v} className="flex items-center gap-1">
            <kbd className="kbd">{k}</kbd>
            <span className="text-slate-500">{v}</span>
          </span>
        ))}
      </div>
    </footer>
  );
}
