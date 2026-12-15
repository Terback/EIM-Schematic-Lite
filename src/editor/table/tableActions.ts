// v0.9.6 Table Object: store-facing actions shared by blank tables and BOM tables (insert,
// in-place cell editing, row / column commands, sorting, CSV / copy, column-width drags). Each
// content change is one undo step.

import { useEditor, type TableCell } from '../../store/editorStore';
import type { Point, Shape } from '../../types';
import { newId } from '../../utils/id';
import { addShape } from '../tools/docOps';
import { toLocal, toWorld } from '../geometry/shapes';
import { downloadBlob } from '../../persistence/projectFiles';
import {
  blankTable,
  deleteColumn,
  deleteRow,
  insertColumn,
  insertRow,
  isTable,
  moveColumn,
  moveRow,
  nextCell,
  setCell,
  setColumnEdge,
  sortRows,
  tableCellAt,
  tableCsv,
  tableLayout,
  tableTsv,
} from './table';

const st = () => useEditor.getState();

/** The table shape `id` in the current document, if it is one. */
export function tableShape(id: string): (Shape & { table: NonNullable<Shape['table']> }) | null {
  const s = (st().doc.shapes ?? []).find((x) => x.id === id);
  return s && isTable(s) ? s : null;
}

/** Replace table `id` by `fn(table)` as one undo step (nothing when unchanged). */
export function updateTable(id: string, fn: (s: Shape) => Shape): boolean {
  const s = st();
  const t = tableShape(id);
  if (!t) return false;
  const n = fn(t);
  if (n === t || JSON.stringify(n) === JSON.stringify(t)) return false;
  s.commit({ ...s.doc, shapes: (s.doc.shapes ?? []).map((x) => (x.id === id ? n : x)) });
  return true;
}

// ───────────────────────── Insert Table (toolbar) ─────────────────────────

/** A blank `rows` × `cols` table at the view centre, selected (one undo step). */
export function insertBlankTable(rows: number, cols: number): string {
  const s = st();
  if (s.tool.kind !== 'select') s.setTool({ kind: 'select' });
  const g = s.settings.gridSize || 10;
  const snap = (v: number) => Math.round(v / g) * g;
  const probe = blankTable(rows, cols, { x: 0, y: 0 }, newId('s'));
  const v = s.view;
  const cx = (s.viewport.width / 2 - v.offsetX) / v.zoom;
  const cy = (s.viewport.height / 2 - v.offsetY) / v.zoom;
  const shape = { ...probe, x: snap(cx - probe.w / 2), y: snap(cy - probe.h / 2) };
  s.commit(addShape(s.doc, shape));
  s.setSelection([shape.id]);
  return shape.id;
}

// ───────────────────────── In-place cell editing ─────────────────────────

/** The topmost table cell under world point `p` among tables hit there. */
export function cellUnder(id: string, p: Point): TableCell | null {
  const t = tableShape(id);
  const c = t && tableCellAt(t, p);
  return c ? { id, ...c } : null;
}

/** Start editing a cell in place (double-click): the table becomes the selection. */
export function startCellEdit(c: TableCell) {
  const s = st();
  if (!tableShape(c.id)) return;
  if (s.tool.kind !== 'select') s.setTool({ kind: 'select' });
  s.setContextMenu(null);
  s.setSelection([c.id]);
  s.setTableEdit(c);
}

/**
 * Finish the in-place edit with `value` (one undo step when it changed), then edit the next cell
 * (`'next'` = Tab, `'prev'` = Shift+Tab, `'down'` = Enter) or stop.
 */
export function commitCellEdit(value: string, go: 'next' | 'prev' | 'down' | null = null) {
  const s = st();
  const e = s.tableEdit;
  if (!e) return;
  updateTable(e.id, (t) => setCell(t, e.row, e.col, value));
  const t = tableShape(e.id);
  let to: TableCell | null = null;
  if (t && go === 'next') to = (n => n && { id: e.id, ...n })(nextCell(t.table, e.row, e.col));
  else if (t && go === 'prev') to = (n => n && { id: e.id, ...n })(nextCell(t.table, e.row, e.col, true));
  else if (t && go === 'down') {
    // The same column in the next data row (section headings are skipped).
    let r = e.row + 1;
    while (r < t.table.rows.length && t.table.rows[r].section) r++;
    if (r < t.table.rows.length) to = { id: e.id, row: r, col: e.col };
  }
  s.setTableEdit(to);
}

export function cancelCellEdit() {
  st().setTableEdit(null);
}

// ───────────────────────── Row / column commands (right-click, Properties) ─────────────────────────

export type TableOp =
  | 'row-above'
  | 'row-below'
  | 'row-delete'
  | 'row-up'
  | 'row-down'
  | 'col-left'
  | 'col-right'
  | 'col-delete'
  | 'col-move-left'
  | 'col-move-right'
  | 'sort-asc'
  | 'sort-desc';

/** Can `op` apply at cell `c` (row -1 = header)? */
export function tableOpEnabled(c: TableCell, op: TableOp): boolean {
  const t = tableShape(c.id)?.table;
  if (!t) return false;
  const n = t.rows.length;
  const m = t.columns.length;
  const section = c.row >= 0 && !!t.rows[c.row]?.section;
  switch (op) {
    case 'row-above':
      return c.row >= 0;
    case 'row-below':
      return true;
    case 'row-delete':
      return c.row >= 0;
    case 'row-up':
      return c.row > 0;
    case 'row-down':
      return c.row >= 0 && c.row < n - 1;
    case 'col-left':
    case 'col-right':
      return m < 40 && !section;
    case 'col-delete':
      return m > 1 && !section;
    case 'col-move-left':
      return c.col > 0 && !section;
    case 'col-move-right':
      return c.col < m - 1 && !section;
    case 'sort-asc':
    case 'sort-desc':
      return n > 1 && !section;
  }
}

/** Apply a row / column / sort command at cell `c` (one undo step). */
export function tableOp(c: TableCell, op: TableOp) {
  if (!tableOpEnabled(c, op)) return;
  const fn: Record<TableOp, (s: Shape) => Shape> = {
    'row-above': (s) => insertRow(s, c.row),
    'row-below': (s) => insertRow(s, c.row + 1),
    'row-delete': (s) => deleteRow(s, c.row),
    'row-up': (s) => moveRow(s, c.row, c.row - 1),
    'row-down': (s) => moveRow(s, c.row, c.row + 1),
    'col-left': (s) => insertColumn(s, c.col),
    'col-right': (s) => insertColumn(s, c.col + 1),
    'col-delete': (s) => deleteColumn(s, c.col),
    'col-move-left': (s) => moveColumn(s, c.col, c.col - 1),
    'col-move-right': (s) => moveColumn(s, c.col, c.col + 1),
    'sort-asc': (s) => sortRows(s, c.col, 'asc'),
    'sort-desc': (s) => sortRows(s, c.col, 'desc'),
  };
  st().setTableEdit(null);
  updateTable(c.id, fn[op]);
}

// ───────────────────────── CSV / clipboard ─────────────────────────

/** Download a table as CSV (UTF-8 with BOM so spreadsheets read µ and Ω). */
export function exportTableCsv(id: string) {
  const t = tableShape(id);
  if (!t) return;
  downloadBlob(new Blob(['﻿' + tableCsv(t.table)], { type: 'text/csv;charset=utf-8' }), t.table.bom ? 'component-list.csv' : 'table.csv');
}

/** Copy a table as tab-separated text (pastes into spreadsheets and documents). */
export async function copyTableText(id: string): Promise<boolean> {
  const t = tableShape(id);
  if (!t) return false;
  try {
    await navigator.clipboard.writeText(tableTsv(t.table));
    st().showToast('Table copied as text.');
    return true;
  } catch {
    st().showToast('Could not copy: the browser refused clipboard access.');
    return false;
  }
}

/** The one selected table, if any. */
export function selectedTable(): Shape | null {
  const s = st();
  return s.selection.length === 1 ? tableShape(s.selection[0]) : null;
}

// ───────────────────────── Column-width handles ─────────────────────────

/** The one selected table showing column handles (not while moving). */
export function colTable(): Shape | null {
  const s = st();
  if (s.selection.length !== 1 || s.tool.kind === 'move' || s.tool.kind === 'crop') return null;
  const t = tableShape(s.selection[0]);
  return t && t.table.columns.length > 1 ? t : null;
}

/** Handles on the top edge at each inner column edge (world points). */
export function colHandles(): { col: number; p: Point; a: Point; b: Point }[] {
  const t = colTable();
  if (!t) return [];
  const { xs } = tableLayout(t);
  return xs.slice(1, -1).map((x, i) => ({
    col: i,
    p: toWorld(t, { x: x - t.w / 2, y: -t.h / 2 }),
    a: toWorld(t, { x: x - t.w / 2, y: -t.h / 2 }),
    b: toWorld(t, { x: x - t.w / 2, y: t.h / 2 }),
  }));
}

export function colHandleAt(p: Point, tol: number): { id: string; col: number } | null {
  const t = colTable();
  if (!t) return null;
  const h = colHandles().find((x) => Math.hypot(x.p.x - p.x, x.p.y - p.y) <= tol);
  return h ? { id: t.id, col: h.col } : null;
}

export function startColDrag(id: string, col: number) {
  const s = st();
  s.setTableEdit(null);
  s.setTool({ kind: 'tableCol', id, col, orig: s.doc });
}

export function updateColDrag(p: Point) {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'tableCol') return;
  const orig = (t.orig.shapes ?? []).find((x) => x.id === t.id);
  if (!orig) return;
  const x = toLocal(orig, p).x + orig.w / 2;
  const next = setColumnEdge(orig, t.col, x);
  s.setDocTransient({ ...t.orig, shapes: (t.orig.shapes ?? []).map((x2) => (x2.id === t.id ? next : x2)) });
}

export function finishColDrag(cancel = false) {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'tableCol') return;
  s.setTool({ kind: 'select' });
  if (cancel) s.setDocTransient(t.orig);
  else if (s.doc !== t.orig) s.commit(s.doc, t.orig);
}
