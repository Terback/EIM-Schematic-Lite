import { useEffect, useRef, useState } from 'react';
import { useEditor } from '../store/editorStore';
import * as A from '../editor/actions';
import { cropOf, isFullCrop } from '../editor/images/images';
import { imageShape, resetCrop, startCrop } from '../editor/images/imageActions';
import type { StackOp } from '../editor/geometry/shapes';
import { hasLeads } from '../editor/geometry/leads';

const STACK: { op: StackOp; label: string }[] = [
  { op: 'front', label: 'Bring to Front' },
  { op: 'forward', label: 'Bring Forward' },
  { op: 'backward', label: 'Send Backward' },
  { op: 'back', label: 'Send to Back' },
];

/**
 * Right-click menu: Layer Order (annotation shapes, parts, wire paths, texts), Edit for shapes and
 * configurable instruments / parts, Attach / Detach, Duplicate and Delete.
 * Shapes stack against the circuit as one object, so "Send Backward" from just above it places a
 * shape behind the components and wires; parts, wires and texts order among themselves above the
 * breadboards (editor/geometry/layerOrder.ts).
 */
export function ShapeContextMenu() {
  const menu = useEditor((s) => s.contextMenu);
  const setMenu = useEditor((s) => s.setContextMenu);
  const ref = useRef<HTMLDivElement>(null);
  const [layerOpen, setLayerOpen] = useState(false);

  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setMenu(null);
    };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [menu, setMenu]);

  useEffect(() => setLayerOpen(false), [menu]);

  if (!menu) return null;
  const att = A.attachState();
  const shapes = A.stackTargets();
  const layered = shapes.length + A.layerTargets().length > 0;
  const run = (fn: () => void) => () => {
    setMenu(null);
    fn();
  };
  const item = 'block w-full px-3 py-1 text-left hover:bg-blue-50';
  const bend = menu.bend;
  // One product illustration: attach to a breadboard / change board / detach.
  const comp = menu.component ? useEditor.getState().doc.components.find((c) => c.id === menu.component) : undefined;
  const choices = comp ? A.attachChoices(comp.id) : [];
  // One part with stretchable leads (v0.9.4): edit / reset its leads.
  const leadsOk = !!comp && hasLeads(useEditor.getState().getSym(comp.symbolId));
  // One image: crop it / undo its crop.
  const image = shapes.length === 1 ? imageShape(useEditor.getState().doc, shapes[0]) : null;
  return (
    <div
      ref={ref}
      role="menu"
      className="absolute z-20 min-w-[11rem] rounded border border-slate-300 bg-white py-1 text-xs text-slate-700 shadow-lg"
      style={{ left: menu.x, top: menu.y }}
      onContextMenu={(e) => e.preventDefault()}
      data-testid="shape-menu"
    >
      {bend && (
        <>
          {bend.index === undefined ? (
            <button role="menuitem" className={item} onClick={run(() => A.addBendPoint(bend.wire, bend.at))} data-testid="menu-bend-add">
              Add Bend Point
            </button>
          ) : (
            <button role="menuitem" className={item} onClick={run(() => A.removeBendPoint(bend.wire, bend.index!))} data-testid="menu-bend-remove">
              Remove Bend Point
            </button>
          )}
          <button
            role="menuitem"
            className={item}
            onClick={run(() => useEditor.getState().setDialog({ type: 'wire-color', ids: [bend.wire] }))}
            data-testid="menu-edit"
          >
            Edit…<span className="float-right text-slate-400">E</span>
          </button>
          <div className="my-1 border-t border-slate-200" />
        </>
      )}
      {layered && (
        <>
          <div className="relative" onMouseEnter={() => setLayerOpen(true)} onMouseLeave={() => setLayerOpen(false)}>
            <button
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={layerOpen}
              className={item}
              onClick={() => setLayerOpen((v) => !v)}
              data-testid="menu-layer"
            >
              Layer Order<span className="float-right text-slate-400">▸</span>
            </button>
            {layerOpen && (
              <div
                role="menu"
                className="absolute left-full top-0 -mt-1 min-w-[10rem] rounded border border-slate-300 bg-white py-1 shadow-lg"
                data-testid="layer-menu"
              >
                {STACK.map((s) => (
                  <button key={s.op} role="menuitem" className={item} onClick={run(() => A.stack(s.op))} data-testid={`stack-${s.op}`}>
                    {s.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="my-1 border-t border-slate-200" />
        </>
      )}
      {!menu.attach && (menu.component || shapes.length > 0) && (
        <button
          role="menuitem"
          className={item}
          onClick={run(() => (menu.component ? useEditor.getState().setDialog({ type: 'props', id: menu.component }) : A.editShapes(A.stackTargets())))}
          data-testid="menu-edit"
        >
          Edit…<span className="float-right text-slate-400">E</span>
        </button>
      )}
      {!menu.attach && leadsOk && comp && (
        <>
          <button role="menuitem" className={item} onClick={run(() => A.toggleLeadEdit(comp.id))} data-testid="menu-edit-leads">
            Edit Leads<span className="float-right text-slate-400">B</span>
          </button>
          {A.hasStretchedLeads([comp.id]) && (
            <button role="menuitem" className={item} onClick={run(() => A.resetLeadsOf([comp.id]))} data-testid="menu-reset-leads">
              Reset Leads
            </button>
          )}
        </>
      )}
      {!menu.attach && image && (
        <>
          <button role="menuitem" className={item} onClick={run(() => startCrop(image.s.id))} data-testid="menu-crop">
            Crop…
          </button>
          {!isFullCrop(cropOf(image.s, image.a), image.a) && (
            <button role="menuitem" className={item} onClick={run(() => resetCrop(image.s.id))} data-testid="menu-reset-crop">
              Reset Crop
            </button>
          )}
        </>
      )}
      {comp && choices.length > 0 && (
        <>
          {choices.map((b) => (
            <button
              key={b.id}
              role="menuitem"
              className={item}
              onClick={run(() => A.attachComponent(comp.id, b.id))}
              data-testid={`menu-attach-to-${b.id}`}
            >
              {comp.mount ? 'Move attachment to' : 'Attach to'} {b.name}
            </button>
          ))}
        </>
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
