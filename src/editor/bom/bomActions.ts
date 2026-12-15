// v0.9.6 Component List / BOM: store-facing actions (open the preview, insert a table, Refresh
// BOM, column-width drags). Generating or previewing never changes the document; inserting and
// refreshing are single undo steps.

import { useEditor } from '../../store/editorStore';
import type { BomSource, Point, Shape } from '../../types';
import { newId } from '../../utils/id';
import { addShape, selectionRect } from '../tools/docOps';
import { toLocal, toWorld } from '../geometry/shapes';
import { buildBom, createBomTable, refreshBomTable } from './bom';
import { isTable, setColumnEdge, tableLayout } from './table';

const st = () => useEditor.getState();

/** Selected objects a BOM can list: components and jumper wires. */
export function bomSelectionIds(): string[] {
  const s = st();
  const sel = new Set(s.selection);
  return [...s.doc.components.filter((c) => sel.has(c.id)).map((c) => c.id), ...s.doc.wires.filter((w) => sel.has(w.id) && w.style === 'jumper').map((w) => w.id)];
}

/** Open the BOM preview for the selection (if it has components) or the whole drawing. */
export function openBom(scope?: 'selection' | 'drawing') {
  const s = st();
  if (s.tool.kind !== 'select') s.setTool({ kind: 'select' });
  s.setContextMenu(null);
  s.setDialog({ type: 'bom', scope: scope ?? (bomSelectionIds().length ? 'selection' : 'drawing') });
}

/** Where a new table goes: right of its sources when that is in view, else the view centre. */
function tablePlace(source: BomSource, w: number, h: number): Point {
  const s = st();
  const g = s.settings.gridSize || 10;
  const snap = (v: number) => Math.round(v / g) * g;
  const v = s.view;
  const view = { x: -v.offsetX / v.zoom, y: -v.offsetY / v.zoom, w: s.viewport.width / v.zoom, h: s.viewport.height / v.zoom };
  // Everything drawn around the sources (labels and wires included), so the table never covers them.
  const d = s.doc;
  const ids = new Set(
    source.scope === 'selection' ? [...source.ids, ...s.selection] : [...d.components, ...d.wires, ...d.texts, ...(d.shapes ?? [])].map((o) => o.id),
  );
  const r = ids.size ? selectionRect(s.doc, ids, s.getSym) : null;
  // Always beside the sources (never on top of them); insertBomTable pans the view to it.
  if (r) return { x: snap(r.x + r.w + 40), y: snap(r.y) };
  return { x: snap(view.x + view.w / 2 - w / 2), y: snap(view.y + view.h / 2 - h / 2) };
}

/** Insert the BOM as an editable table shape (one undo step) and select it. */
export function insertBomTable(source: BomSource): string | null {
  const s = st();
  const { cols, rows } = buildBom(s.doc, source, s.getSym);
  const probe = createBomTable(source, cols, rows, { x: 0, y: 0 }, newId('s'));
  const at = tablePlace(source, probe.w, probe.h);
  const shape = { ...probe, x: at.x, y: at.y };
  s.commit(addShape(s.doc, shape));
  s.setSelection([shape.id]);
  // Pan (zoom unchanged) so the new table is visible when it landed outside the view.
  const v = s.view;
  const vw = s.viewport.width / v.zoom;
  const vh = s.viewport.height / v.zoom;
  const vx = -v.offsetX / v.zoom;
  const vy = -v.offsetY / v.zoom;
  const fits = shape.x >= vx && shape.y >= vy && shape.x + shape.w <= vx + vw && shape.y + shape.h <= vy + vh;
  if (!fits && s.viewport.width > 0) {
    // Show the table's top-left part when it is larger than the view.
    const cx = shape.w <= vw ? shape.x + shape.w / 2 : shape.x + vw / 2 - 20;
    const cy = shape.h <= vh ? shape.y + shape.h / 2 : shape.y + vh / 2 - 20;
    s.setView({ ...v, offsetX: s.viewport.width / 2 - cx * v.zoom, offsetY: s.viewport.height / 2 - cy * v.zoom });
  }
  return shape.id;
}

/** Message for a refresh result (cells are regenerated: manual edits are replaced). */
function refreshMessage(changed: number, missing: number): string {
  const parts = [changed ? `BOM refreshed: ${changed} row${changed === 1 ? '' : 's'} updated` : 'BOM refreshed: no changes'];
  if (missing) parts.push(`${missing} source object${missing === 1 ? ' no longer exists' : 's no longer exist'} (removed from the list)`);
  return parts.join('; ') + '.';
}

/** Refresh BOM on a table: re-read its source objects (one undo step when anything changed). */
export function refreshBom(id: string) {
  const s = st();
  const shape = (s.doc.shapes ?? []).find((x) => x.id === id);
  if (!shape) return;
  const r = refreshBomTable(s.doc, shape, s.getSym);
  if (!r) return;
  const changedShape = JSON.stringify(r.shape) !== JSON.stringify(shape);
  if (changedShape) s.commit({ ...s.doc, shapes: (s.doc.shapes ?? []).map((x) => (x.id === id ? r.shape : x)) });
  s.showToast(refreshMessage(r.changed, r.missing));
}

/** The one selected BOM table (Refresh BOM in the context menu), if any. */
export function selectedBomTable(): Shape | null {
  const s = st();
  if (s.selection.length !== 1) return null;
  const t = (s.doc.shapes ?? []).find((x) => x.id === s.selection[0]);
  return t && isTable(t) && t.table.bom ? t : null;
}

// ───────────────────────── Column-width handles ─────────────────────────

/** The one selected table showing column handles (not while moving). */
export function colTable(): Shape | null {
  const s = st();
  if (s.selection.length !== 1 || s.tool.kind === 'move' || s.tool.kind === 'crop') return null;
  const t = (s.doc.shapes ?? []).find((x) => x.id === s.selection[0]);
  return t && isTable(t) && t.table.columns.length > 1 ? t : null;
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
