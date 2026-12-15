import { useEffect, useRef, useState } from 'react';
import { useEditor, type TableCell } from '../store/editorStore';
import { worldToScreen } from '../editor/geometry/view';
import { FONT_FAMILIES } from '../editor/text/textLayout';
import { cellBox, cellValue } from '../editor/table/table';
import { cancelCellEdit, commitCellEdit, tableShape } from '../editor/table/tableActions';

/**
 * v0.9.6 in-place table cell editor (double-click a cell or header): an input laid over the cell,
 * turned with the table. Enter = save and go down, Tab / Shift+Tab = save and go to the next /
 * previous cell, Esc = discard, clicking elsewhere = save. Each saved change is one undo step.
 */
export function TableCellEditor() {
  const edit = useEditor((s) => s.tableEdit);
  const selection = useEditor((s) => s.selection);
  const toolKind = useEditor((s) => s.tool.kind);
  const dialog = useEditor((s) => s.dialog);
  useEditor((s) => s.doc);
  useEditor((s) => s.view);
  const stale = !!edit && (!tableShape(edit.id) || toolKind !== 'select' || !!dialog || selection.length !== 1 || selection[0] !== edit.id);
  useEffect(() => {
    if (stale) cancelCellEdit();
  }, [stale]);
  if (!edit || stale) return null;
  return <CellInput key={`${edit.id}:${edit.row}:${edit.col}`} edit={edit} />;
}

function CellInput({ edit }: { edit: TableCell }) {
  const view = useEditor((s) => s.view);
  const t = tableShape(edit.id)!;
  const [value, setValue] = useState(() => cellValue(t.table, edit.row, edit.col));
  const done = useRef(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const box = cellBox(t, edit.row, edit.col);
  if (!box) return null;
  const c = worldToScreen(view, box.c);
  const st = t.table.style;
  const section = edit.row >= 0 && t.table.rows[edit.row]?.section;
  const align = section ? 'left' : (t.table.columns[edit.col]?.align ?? 'left');
  const finish = (go: 'next' | 'prev' | 'down' | null) => {
    if (done.current) return;
    done.current = true;
    commitCellEdit(value, go);
  };
  return (
    <input
      ref={ref}
      value={value}
      spellCheck={false}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(null)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          finish('down');
        } else if (e.key === 'Tab') {
          e.preventDefault();
          finish(e.shiftKey ? 'prev' : 'next');
        } else if (e.key === 'Escape') {
          e.preventDefault();
          done.current = true;
          cancelCellEdit();
        }
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className="absolute z-10 rounded-[2px] border-0 bg-white px-1 text-slate-900 shadow outline outline-2 outline-blue-500"
      style={{
        left: c.x,
        top: c.y,
        width: Math.max(40, box.w * view.zoom),
        height: Math.max(18, box.h * view.zoom),
        transform: `translate(-50%, -50%) rotate(${t.rotation}deg)`,
        fontSize: Math.max(11, st.fontSize * view.zoom),
        fontFamily: st.font ? FONT_FAMILIES[st.font] : undefined,
        fontWeight: edit.row === -1 || section ? 600 : 400,
        textAlign: align,
      }}
      aria-label={edit.row === -1 ? 'Column title' : 'Table cell'}
      data-testid="table-cell-editor"
    />
  );
}
