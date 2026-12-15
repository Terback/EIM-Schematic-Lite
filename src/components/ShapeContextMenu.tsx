import { useEffect, useRef, useState } from 'react';
import { useEditor } from '../store/editorStore';
import * as A from '../editor/actions';
import { cropOf, isFullCrop } from '../editor/images/images';
import { imageShape, resetCrop, startCrop } from '../editor/images/imageActions';
import type { StackOp } from '../editor/geometry/shapes';
import type { AlignOp } from '../editor/tools/align';
import { hasLeads } from '../editor/geometry/leads';
import { bomSelectionIds, openBom, refreshBom, selectedBomTable } from '../editor/bom/bomActions';

const ALIGN: { op: AlignOp; label: string; sep?: boolean }[] = [
  { op: 'left', label: 'Align Left' },
  { op: 'center', label: 'Align Center' },
  { op: 'right', label: 'Align Right' },
  { op: 'top', label: 'Align Top', sep: true },
  { op: 'middle', label: 'Align Middle' },
  { op: 'bottom', label: 'Align Bottom' },
  { op: 'dist-h', label: 'Distribute Horizontally', sep: true },
  { op: 'dist-v', label: 'Distribute Vertically' },
  { op: 'match-w', label: 'Match Width', sep: true },
  { op: 'match-h', label: 'Match Height' },
  { op: 'match-size', label: 'Match Size' },
];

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
  const [alignOpen, setAlignOpen] = useState(false);

  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setMenu(null);
    };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [menu, setMenu]);

  useEffect(() => {
    setLayerOpen(false);
    setAlignOpen(false);
  }, [menu]);

  if (!menu) return null;
  const att = A.attachState();
  const shapes = A.stackTargets();
  const layered = shapes.length + A.layerTargets().length > 0;
  const aligned = A.alignCount();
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
  // v0.9.6: Component List for selected components / jumper wires; Refresh BOM for one BOM table.
  const bomCount = bomSelectionIds().length;
  const bomTable = selectedBomTable();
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
      {aligned >= 2 && !bend && (
        <div className="relative" onMouseEnter={() => setAlignOpen(true)} onMouseLeave={() => setAlignOpen(false)}>
          <button role="menuitem" aria-haspopup="menu" aria-expanded={alignOpen} className={item} onClick={() => setAlignOpen((v) => !v)} data-testid="menu-align">
            Align<span className="float-right text-slate-400">▸</span>
          </button>
          {alignOpen && (
            <div role="menu" className="absolute left-full top-0 -mt-1 min-w-[12rem] rounded border border-slate-300 bg-white py-1 shadow-lg" data-testid="align-menu">
              {ALIGN.map((a) => {
                const off = (a.op.startsWith('dist') && aligned < 3) || (a.op.startsWith('match') && shapes.length < 2);
                return (
                  <div key={a.op}>
                    {a.sep && <div className="my-1 border-t border-slate-200" />}
                    <button role="menuitem" disabled={off} className={`${item} disabled:text-slate-300 disabled:hover:bg-transparent`} onClick={run(() => A.alignSelection(a.op))} data-testid={`align-${a.op}`}>
                      {a.label}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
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
      {!bend && bomCount > 0 && (
        <button role="menuitem" className={item} onClick={run(() => openBom('selection'))} data-testid="menu-bom">
          Generate Component List (BOM)…
        </button>
      )}
      {!bend && bomTable && (
        <button role="menuitem" className={item} onClick={run(() => refreshBom(bomTable.id))} title="Re-reads the source components; replaces generated cell contents" data-testid="menu-bom-refresh">
          Refresh BOM
        </button>
      )}
      {!bend && (bomCount > 0 || bomTable) && <div className="my-1 border-t border-slate-200" />}
      <button role="menuitem" className={item} onClick={run(A.duplicate)} data-testid="menu-duplicate">
        Duplicate<span className="float-right text-slate-400">Ctrl+D</span>
      </button>
      <button role="menuitem" className={item} onClick={run(A.deleteTargets)} data-testid="menu-delete">
        Delete<span className="float-right text-slate-400">Del</span>
      </button>
    </div>
  );
}
