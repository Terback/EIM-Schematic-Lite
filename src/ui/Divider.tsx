import { useState } from 'react';
import { PANEL_LIMITS, startResize, useWorkspace, type PanelId } from './workspace';

/**
 * A draggable panel divider (V2.0.1): drag to resize, double-click to reset, arrow keys when
 * focused. `edge` is the side of the panel the divider sits on; dragging away from the panel
 * makes it larger.
 */
export function Divider({ id, edge, label, size, className = '' }: { id: PanelId; edge: 'left' | 'right' | 'top'; label: string; size: number; className?: string }) {
  const [active, setActive] = useState(false);
  const vertical = edge !== 'top';
  const dir = edge === 'left' ? -1 : 1;
  const pos =
    edge === 'left'
      ? '-left-[4px] top-0 h-full w-[8px] cursor-col-resize'
      : edge === 'right'
        ? '-right-[4px] top-0 h-full w-[8px] cursor-col-resize'
        : '-top-[4px] left-0 h-[8px] w-full cursor-row-resize';
  return (
    <div
      role="separator"
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-label={label}
      aria-valuemin={PANEL_LIMITS[id].min}
      aria-valuemax={PANEL_LIMITS[id].max}
      aria-valuenow={size}
      tabIndex={0}
      title={`${label} (double-click: default size)`}
      className={`group absolute z-30 touch-none outline-none ${pos} ${className}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        setActive(true);
        startResize(e, id, vertical ? 'x' : 'y', edge === 'top' ? 1 : (dir as 1 | -1));
        const off = () => {
          setActive(false);
          window.removeEventListener('pointerup', off, true);
        };
        window.addEventListener('pointerup', off, true);
      }}
      onDoubleClick={() => useWorkspace.getState().resetPanel(id)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16;
        let d = 0;
        if (vertical) d = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        else d = e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0;
        if (!d) return;
        e.preventDefault();
        e.stopPropagation();
        useWorkspace.getState().setSize(id, size + (vertical ? d * dir : d));
      }}
      data-testid={`divider-${id}`}
    >
      <div
        className={`${vertical ? 'mx-auto h-full w-[2px]' : 'my-auto mt-[3px] h-[2px] w-full'} transition-colors ${
          active ? 'bg-blue-500' : 'group-hover:bg-blue-400 group-focus-visible:bg-blue-400'
        }`}
      />
    </div>
  );
}
