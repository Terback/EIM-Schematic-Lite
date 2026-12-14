import { useEffect, useRef } from 'react';
import { useEditor } from '../store/editorStore';
import * as A from '../editor/actions';
import type { StackOp } from '../editor/geometry/shapes';

const STACK: { op: StackOp; label: string }[] = [
  { op: 'front', label: 'Bring to Front' },
  { op: 'forward', label: 'Bring Forward' },
  { op: 'backward', label: 'Send Backward' },
  { op: 'back', label: 'Send to Back' },
];

/**
 * Right-click menu for annotation shapes (stacking order plus a few common commands) and for
 * configurable instruments (Edit, Duplicate, Delete).
 * The circuit counts as one object in the order, so "Send Backward" from just above it
 * places the shape behind the components and wires.
 */
export function ShapeContextMenu() {
  const menu = useEditor((s) => s.contextMenu);
  const setMenu = useEditor((s) => s.setContextMenu);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setMenu(null);
    };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [menu, setMenu]);

  if (!menu) return null;
  const att = A.attachState();
  const run = (fn: () => void) => () => {
    setMenu(null);
    fn();
  };
  const item = 'block w-full px-3 py-1 text-left hover:bg-blue-50';
  return (
    <div
      ref={ref}
      role="menu"
      className="absolute z-20 min-w-[11rem] rounded border border-slate-300 bg-white py-1 text-xs text-slate-700 shadow-lg"
      style={{ left: menu.x, top: menu.y }}
      onContextMenu={(e) => e.preventDefault()}
      data-testid="shape-menu"
    >
      {!menu.component && !menu.attach && (
        <>
          {STACK.map((s) => (
            <button key={s.op} role="menuitem" className={item} onClick={run(() => A.stack(s.op))} data-testid={`stack-${s.op}`}>
              {s.label}
            </button>
          ))}
          <div className="my-1 border-t border-slate-200" />
        </>
      )}
      {!menu.attach && (
        <button
          role="menuitem"
          className={item}
          onClick={run(() => (menu.component ? useEditor.getState().setDialog({ type: 'props', id: menu.component }) : A.editShapes(A.stackTargets())))}
          data-testid="menu-edit"
        >
          Edit…<span className="float-right text-slate-400">E</span>
        </button>
      )}
      {att.board && att.annotations.length + att.parts.length > 0 && (
        <button role="menuitem" className={item} onClick={run(A.attachToBoard)} data-testid="menu-attach">
          Attach to breadboard
        </button>
      )}
      {att.attached.length > 0 && (
        <button role="menuitem" className={item} onClick={run(A.detachFromBoard)} data-testid="menu-detach">
          Detach from breadboard
        </button>
      )}
      <button role="menuitem" className={item} onClick={run(A.duplicate)} data-testid="menu-duplicate">
        Duplicate<span className="float-right text-slate-400">Ctrl+D</span>
      </button>
      <button role="menuitem" className={item} onClick={run(A.deleteTargets)} data-testid="menu-delete">
        Delete<span className="float-right text-slate-400">Del</span>
      </button>
    </div>
  );
}
