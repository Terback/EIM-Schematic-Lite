// v0.9.6 Component List / BOM: store-facing actions (open the preview, insert a BOM table, Refresh
// BOM). The table itself is the shared Table Object (editor/table). Generating or previewing never changes the document; inserting and
// refreshing are single undo steps.

import { useEditor } from '../../store/editorStore';
import type { BomSource, Point, Shape } from '../../types';
import { newId } from '../../utils/id';
import { addShape, selectionRect } from '../tools/docOps';
import { buildBom, createBomTable, refreshBomTable, type RefreshResult } from './bom';
import { selectedTable } from '../table/tableActions';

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

/** Message for a refresh result. */
export function refreshMessage(r: RefreshResult, keptEdits = false): string {
  const parts: string[] = [];
  if (r.added) parts.push(`${r.added} row${r.added === 1 ? '' : 's'} added`);
  if (r.removed) parts.push(`${r.removed} removed`);
  const upd = r.changed - r.added - r.removed;
  if (upd) parts.push(`${upd} updated`);
  let m = parts.length ? `BOM refreshed: ${parts.join(', ')}` : 'BOM refreshed: no changes';
  if (r.conflicts) m += keptEdits ? `; ${r.conflicts} edited cell${r.conflicts === 1 ? '' : 's'} kept` : `; ${r.conflicts} edited cell${r.conflicts === 1 ? '' : 's'} replaced`;
  if (r.missing) m += `; ${r.missing} source object${r.missing === 1 ? ' no longer exists' : 's no longer exist'}`;
  return m + '.';
}

/**
 * Refresh BOM on a table (one undo step when anything changed). Manual rows, custom columns and
 * row order are kept; when cells edited by hand would change, ask first (bom-refresh dialog).
 */
export function refreshBom(id: string) {
  const s = st();
  const shape = (s.doc.shapes ?? []).find((x) => x.id === id);
  if (!shape) return;
  s.setTableEdit(null);
  const r = refreshBomTable(s.doc, shape, s.getSym);
  if (!r) return;
  if (r.conflicts) {
    s.setDialog({ type: 'bom-refresh', id, conflicts: r.conflicts });
    return;
  }
  applyRefresh(id, false);
}

/** Apply Refresh BOM, replacing or keeping cells edited by hand. */
export function applyRefresh(id: string, keepEdits: boolean) {
  const s = st();
  const shape = (s.doc.shapes ?? []).find((x) => x.id === id);
  const r = shape && refreshBomTable(s.doc, shape, s.getSym, keepEdits);
  if (!shape || !r) return;
  if (JSON.stringify(r.shape) !== JSON.stringify(shape)) s.commit({ ...s.doc, shapes: (s.doc.shapes ?? []).map((x) => (x.id === id ? r.shape : x)) });
  s.showToast(refreshMessage(r, keepEdits));
}

/** The one selected BOM table (Refresh BOM in the context menu), if any. */
export function selectedBomTable(): Shape | null {
  const t = selectedTable();
  return t?.table?.bom ? t : null;
}
