import { useState } from 'react';
import { useEditor } from '../../store/editorStore';
import type { SchematicDoc, Shape, ShapeTable, TableStyle, TextFontFamily } from '../../types';
import { refreshBomTable, TABLE_STRIPE } from '../../editor/bom/bom';
import { tableLayout } from '../../editor/bom/table';
import { ANNOTATION_COLORS, ColorPicker } from '../ColorPicker';
import { Modal } from './Modal';

/**
 * v0.9.6 table editor (E on a table): cell contents, column widths, text / header / grid styling
 * and, for a generated Component List, Refresh BOM. Changes preview live; Apply is one undo
 * step, Cancel restores the document.
 */
export function TableDialog({ id }: { id: string }) {
  const commit = useEditor((s) => s.commit);
  const setDocTransient = useEditor((s) => s.setDocTransient);
  const setDialog = useEditor((s) => s.setDialog);
  const getSym = useEditor((s) => s.getSym);
  const [base] = useState(() => useEditor.getState().doc);
  const orig = (base.shapes ?? []).find((x) => x.id === id);
  const [s, setS] = useState<Shape | undefined>(orig);
  const [note, setNote] = useState('');
  if (!orig || !s?.table) return null;
  const t = s.table;

  const docWith = (x: Shape): SchematicDoc => ({ ...base, shapes: (base.shapes ?? []).map((o) => (o.id === id ? x : o)) });
  const update = (x: Shape) => {
    setS(x);
    setDocTransient(docWith(x));
  };
  const upTable = (p: Partial<ShapeTable>) => update({ ...s, table: { ...t, ...p } });
  const upStyle = (p: Partial<TableStyle>) => upTable({ style: { ...t.style, ...p } });
  const setCell = (r: number, c: number, v: string) => upTable({ rows: t.rows.map((row, i) => (i === r ? { ...row, cells: row.cells.map((x, j) => (j === c ? v : x)) } : row)) });
  const setTitle = (c: number, v: string) => upTable({ columns: t.columns.map((col, j) => (j === c ? { ...col, title: v } : col)) });
  // Column widths in world units: changing one keeps the others, so the table grows or shrinks.
  const { xs } = tableLayout(s);
  const widths = t.columns.map((_, j) => Math.round((xs[j + 1] - xs[j]) * 10) / 10);
  const setWidth = (c: number, v: number) => {
    if (!Number.isFinite(v)) return;
    const ws = widths.map((w, j) => (j === c ? Math.min(2000, Math.max(8, v)) : w));
    update({ ...s, w: ws.reduce((a, b) => a + b, 0), table: { ...t, columns: t.columns.map((col, j) => ({ ...col, width: ws[j] })) } });
  };
  const refresh = () => {
    const r = refreshBomTable(base, s, getSym);
    if (!r) return;
    update(r.shape);
    setNote(
      (r.changed ? `${r.changed} row${r.changed === 1 ? '' : 's'} updated from the source components.` : 'Already up to date.') +
        (r.missing ? ` ${r.missing} source object${r.missing === 1 ? ' no longer exists' : 's no longer exist'} and ${r.missing === 1 ? 'was' : 'were'} removed.` : ''),
    );
  };
  const changed = JSON.stringify(s) !== JSON.stringify(orig);
  const close = () => {
    if (useEditor.getState().doc !== base) setDocTransient(base);
    setDialog(null);
  };
  const apply = () => {
    if (changed) commit(docWith(s), base);
    else if (useEditor.getState().doc !== base) setDocTransient(base);
    setDialog(null);
  };
  const lab = 'text-[12px] text-slate-500';
  const cellIn = 'w-full min-w-[3.5rem] rounded border border-slate-200 px-1.5 py-0.5 text-[12px] focus:border-blue-400 focus:outline-none';
  const bom = t.bom;

  return (
    <Modal
      title={bom ? 'Component List (BOM) Table' : 'Table'}
      onClose={close}
      width={760}
      footer={
        <>
          <button className="btn" onClick={close} data-testid="table-cancel">
            Cancel
          </button>
          <button className="btn-primary" onClick={apply} data-testid="table-ok">
            Apply
          </button>
        </>
      }
    >
      {bom && (
        <div className="mb-3 flex items-start gap-3 rounded border border-blue-100 bg-blue-50 px-3 py-2 text-[12px] text-slate-700">
          <div className="flex-1 leading-snug">
            Generated from {bom.scope === 'drawing' ? 'the entire drawing' : `${bom.ids.length} selected object${bom.ids.length === 1 ? '' : 's'}`} (
            {bom.options.mode === 'grouped' ? 'grouped' : 'detailed'}). <b>Refresh BOM</b> re-reads the source components and replaces the generated cell
            contents, including manual edits to them; styling and column widths are kept.
            {note && (
              <div className="mt-1 font-medium text-blue-800" data-testid="table-refresh-note">
                {note}
              </div>
            )}
          </div>
          <button className="btn shrink-0" onClick={refresh} data-testid="table-refresh">
            Refresh BOM
          </button>
        </div>
      )}
      <div className="max-h-[32vh] overflow-auto rounded border border-slate-200" data-testid="table-cells">
        <table className="border-collapse">
          <thead className="sticky top-0 bg-slate-50">
            <tr>
              {t.columns.map((c, j) => (
                <th key={j} className="p-1 align-top">
                  <input className={`${cellIn} font-semibold`} value={c.title} onChange={(e) => setTitle(j, e.target.value)} data-testid={`table-title-${j}`} />
                  <label className="mt-0.5 flex items-center gap-1 text-[10.5px] font-normal text-slate-500">
                    width
                    <input
                      type="number"
                      min={8}
                      step={5}
                      className="w-16 rounded border border-slate-200 px-1 py-0 text-[11px]"
                      value={widths[j]}
                      onChange={(e) => setWidth(j, e.target.valueAsNumber)}
                      data-testid={`table-width-${j}`}
                    />
                  </label>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r, i) => (
              <tr key={i}>
                {r.section ? (
                  <td colSpan={t.columns.length} className="p-1">
                    <input className={`${cellIn} font-semibold`} value={r.cells[0] ?? ''} onChange={(e) => setCell(i, 0, e.target.value)} data-testid={`table-cell-${i}-0`} />
                  </td>
                ) : (
                  r.cells.map((c, j) => (
                    <td key={j} className="p-1">
                      <input className={cellIn} value={c} onChange={(e) => setCell(i, j, e.target.value)} data-testid={`table-cell-${i}-${j}`} />
                    </td>
                  ))
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2">
        <span className={lab}>Font</span>
        <div className="flex items-center gap-2 text-[12px]">
          <input
            type="number"
            min={4}
            max={72}
            step={0.5}
            className="input w-20 py-1"
            value={t.style.fontSize}
            onChange={(e) => Number.isFinite(e.target.valueAsNumber) && upStyle({ fontSize: Math.min(72, Math.max(4, e.target.valueAsNumber)) })}
            data-testid="table-font-size"
          />
          <select
            className="input py-1"
            value={t.style.font ?? ''}
            onChange={(e) => upStyle({ font: (e.target.value || undefined) as TextFontFamily | undefined })}
            data-testid="table-font"
          >
            <option value="">Theme font</option>
            <option value="sans">Sans-serif</option>
            <option value="serif">Serif</option>
            <option value="mono">Monospace</option>
          </select>
        </div>
        <span className={lab}>Text colour</span>
        <ColorPicker value={t.style.color} onChange={(c) => c && upStyle({ color: c })} presets={ANNOTATION_COLORS} allowNone={false} testId="table-color" />
        <span className={lab}>Header text</span>
        <ColorPicker value={t.style.headerColor} onChange={(c) => c && upStyle({ headerColor: c })} presets={ANNOTATION_COLORS} allowNone={false} testId="table-header-color" />
        <span className={lab}>Header background</span>
        <ColorPicker
          value={t.style.headerBg ?? undefined}
          onChange={(c) => upStyle({ headerBg: c ?? null })}
          presets={[['Light gray', '#eef2f7'], ['Light blue', '#dbeafe'], ...ANNOTATION_COLORS]}
          noneLabel="None"
          testId="table-header-bg"
        />
        <span className={lab}>Border</span>
        <div className="flex flex-wrap items-center gap-2">
          <ColorPicker
            value={s.stroke ?? undefined}
            onChange={(c) => update({ ...s, stroke: c ?? null })}
            presets={[['Slate', '#64748b'], ...ANNOTATION_COLORS]}
            noneLabel="No border"
            testId="table-border"
          />
          <input
            type="number"
            min={0.5}
            max={8}
            step={0.5}
            className="input w-16 py-1"
            value={s.strokeWidth}
            onChange={(e) => Number.isFinite(e.target.valueAsNumber) && update({ ...s, strokeWidth: Math.min(8, Math.max(0.5, e.target.valueAsNumber)) })}
            data-testid="table-border-width"
          />
        </div>
        <span className={lab}>Background</span>
        <ColorPicker value={s.fill ?? undefined} onChange={(c) => update({ ...s, fill: c ?? null, fillOpacity: 1 })} presets={ANNOTATION_COLORS} noneLabel="Transparent" testId="table-bg" />
        <span className={lab}>Rows</span>
        <div className="flex flex-wrap items-center gap-2 text-[12px] text-slate-700">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={!!t.style.stripe} onChange={(e) => upStyle({ stripe: e.target.checked ? TABLE_STRIPE : null })} data-testid="table-stripe" />
            Alternating row colour
          </label>
          {t.style.stripe && (
            <ColorPicker
              value={t.style.stripe}
              onChange={(c) => c && upStyle({ stripe: c })}
              presets={[['Light gray', TABLE_STRIPE], ['Light blue', '#eff6ff'], ['Light yellow', '#fefce8']]}
              allowNone={false}
              testId="table-stripe-color"
            />
          )}
        </div>
      </div>
    </Modal>
  );
}
