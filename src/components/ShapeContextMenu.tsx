import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useEditor } from '../store/editorStore';
import { useUiScale } from '../ui/scale';
import * as A from '../editor/actions';
import { cropOf, isFullCrop } from '../editor/images/images';
import { imageShape, resetCrop, startCrop } from '../editor/images/imageActions';
import type { StackOp } from '../editor/geometry/shapes';
import type { AlignOp } from '../editor/tools/align';
import { hasLeads } from '../editor/geometry/leads';
import { bomSelectionIds, openBom, refreshBom, selectedBomTable } from '../editor/bom/bomActions';
import { copyTableText, exportTableCsv, selectedTable, startCellEdit, tableOp, tableOpEnabled, type TableOp } from '../editor/table/tableActions';

// v0.9.6 Table submenu (right-click a cell of the selected table).
const TABLE_OPS: { op: TableOp; label: string; sep?: boolean }[] = [
  { op: 'row-above', label: 'Insert Row Above' },
  { op: 'row-below', label: 'Insert Row Below' },
  { op: 'row-up', label: 'Move Row Up' },
  { op: 'row-down', label: 'Move Row Down' },
  { op: 'row-delete', label: 'Delete Row' },
  { op: 'col-left', label: 'Insert Column Left', sep: true },
  { op: 'col-right', label: 'Insert Column Right' },
  { op: 'col-move-left', label: 'Move Column Left' },
  { op: 'col-move-right', label: 'Move Column Right' },
  { op: 'col-delete', label: 'Delete Column' },
  { op: 'sort-asc', label: 'Sort by This Column A→Z', sep: true },
  { op: 'sort-desc', label: 'Sort by This Column Z→A' },
];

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
  const [tableOpen, setTableOpen] = useState(false);
  // V2.0.1: the menu is drawn at the Interface Scale; its position (main-relative px) is kept
  // and nudged so the menu stays inside the canvas area.
  const z = useUiScale((s) => s.effective) || 1;
  const [nudge, setNudge] = useState({ x: 0, y: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.parentElement?.getBoundingClientRect();
    if (!el || !box) return;
    const r = el.getBoundingClientRect();
    const x = Math.min(0, box.right - 4 - (r.right - nudge.x));
    const y = Math.min(0, box.bottom - 4 - (r.bottom - nudge.y));
    const nx = Math.max(x, box.left + 4 - (r.left - nudge.x));
    const ny = Math.max(y, box.top + 4 - (r.top - nudge.y));
    if (nx !== nudge.x || ny !== nudge.y) setNudge({ x: nx, y: ny });
  });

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
    setTableOpen(false);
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
  const table = selectedTable();
  const cell = menu.cell && table && menu.cell.id === table.id ? menu.cell : null;
  return (
    <div
      ref={ref}
      role="menu"
      className="ui-zoom absolute z-20 min-w-[11rem] rounded border border-slate-300 bg-white py-1 text-[12.5px] text-slate-700 shadow-lg"
      style={{ left: (menu.x + nudge.x) / z, top: (menu.y + nudge.y) / z }}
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
      {!bend && table && (
        <>
          {cell && (
            <button role="menuitem" className={item} onClick={run(() => startCellEdit(cell))} data-testid="menu-table-edit-cell">
              {cell.row === -1 ? 'Rename Column' : 'Edit Cell'}
              <span className="float-right text-slate-400">Double-click</span>
            </button>
          )}
          {cell && (
            <div className="relative" onMouseEnter={() => setTableOpen(true)} onMouseLeave={() => setTableOpen(false)}>
              <button role="menuitem" aria-haspopup="menu" aria-expanded={tableOpen} className={item} onClick={() => setTableOpen((v) => !v)} data-testid="menu-table">
                Table<span className="float-right text-slate-400">▸</span>
              </button>
              {tableOpen && (
                <div role="menu" className="absolute left-full top-0 -mt-1 min-w-[13rem] rounded border border-slate-300 bg-white py-1 shadow-lg" data-testid="table-menu">
                  {TABLE_OPS.map((o) => (
                    <div key={o.op}>
                      {o.sep && <div className="my-1 border-t border-slate-200" />}
                      <button
                        role="menuitem"
                        disabled={!tableOpEnabled(cell, o.op)}
                        className={`${item} disabled:text-slate-300 disabled:hover:bg-transparent`}
                        onClick={run(() => tableOp(cell, o.op))}
                        data-testid={`table-op-${o.op}`}
                      >
                        {o.label}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <button role="menuitem" className={item} onClick={run(() => exportTableCsv(table.id))} data-testid="menu-table-csv">
            Export Table as CSV
          </button>
          <button role="menuitem" className={item} onClick={run(() => void copyTableText(table.id))} data-testid="menu-table-copy">
            Copy Table as Text
          </button>
        </>
      )}
      {!bend && bomCount > 0 && (
        <button role="menuitem" className={item} onClick={run(() => openBom('selection'))} data-testid="menu-bom">
          Generate Component List (BOM)…
        </button>
      )}
      {!bend && bomTable && (
        <button role="menuitem" className={item} onClick={run(() => refreshBom(bomTable.id))} title="Re-reads the source components by id; keeps added rows and columns, asks before replacing edited cells" data-testid="menu-bom-refresh">
          Refresh BOM
        </button>
      )}
      {!bend && (bomCount > 0 || bomTable || table) && <div className="my-1 border-t border-slate-200" />}
      <button role="menuitem" className={item} onClick={run(A.duplicate)} data-testid="menu-duplicate">
        Duplicate<span className="float-right text-slate-400">Ctrl+D</span>
      </button>
      <button role="menuitem" className={item} onClick={run(A.deleteTargets)} data-testid="menu-delete">
        Delete<span className="float-right text-slate-400">Del</span>
      </button>
    </div>
  );
}
