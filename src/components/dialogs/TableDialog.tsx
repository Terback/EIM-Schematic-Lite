import { useState } from 'react';
import { useEditor } from '../../store/editorStore';
import type { SchematicDoc, Shape, ShapeTable, TableStyle, TextAlign, TextFontFamily } from '../../types';
import { refreshBomTable, type RefreshResult } from '../../editor/bom/bom';
import { refreshMessage } from '../../editor/bom/bomActions';
import {
  cellPad,
  colWidths,
  deleteColumn,
  deleteRow,
  insertColumn,
  insertRow,
  moveColumn,
  moveRow,
  rowMatches,
  setCell,
  setColumnWidth,
  sortRows,
  tableCsv,
  tableTsv,
  TABLE_STRIPE,
} from '../../editor/table/table';
import { downloadBlob } from '../../persistence/projectFiles';
import { ANNOTATION_COLORS, ColorPicker } from '../ColorPicker';
import { Modal } from './Modal';

/**
 * v0.9.6 Table Properties (E on any table, blank or BOM): cell contents with search, sorting,
 * row / column insert, delete and reorder, column titles, widths and alignment, text / header /
 * grid styling and cell padding, CSV / copy, and for a Component List, Refresh BOM (asks before
 * replacing cells edited by hand). Changes preview live; Apply is one undo step, Cancel restores.
 */
export function TableDialog({ id }: { id: string }) {
  const commit = useEditor((s) => s.commit);
  const setDocTransient = useEditor((s) => s.setDocTransient);
  const setDialog = useEditor((s) => s.setDialog);
  const getSym = useEditor((s) => s.getSym);
  const showToast = useEditor((s) => s.showToast);
  const [base] = useState(() => useEditor.getState().doc);
  const orig = (base.shapes ?? []).find((x) => x.id === id);
  const [s, setS] = useState<Shape | undefined>(orig);
  const [note, setNote] = useState('');
  const [query, setQuery] = useState('');
  const [sortCol, setSortCol] = useState(0);
  const [pending, setPending] = useState<RefreshResult | null>(null);
  if (!orig || !s?.table) return null;
  const t = s.table;

  const docWith = (x: Shape): SchematicDoc => ({ ...base, shapes: (base.shapes ?? []).map((o) => (o.id === id ? x : o)) });
  const update = (x: Shape) => {
    setS(x);
    setDocTransient(docWith(x));
  };
  const op = (fn: (x: Shape) => Shape) => update(fn(s));
  const upTable = (p: Partial<ShapeTable>) => update({ ...s, table: { ...t, ...p } });
  const upStyle = (p: Partial<TableStyle>) => upTable({ style: { ...t.style, ...p } });
  const setAlign = (j: number, a: TextAlign) =>
    upTable({ columns: t.columns.map((c, k) => (k === j ? (a === 'left' ? (({ align: _a, ...rest }) => rest)(c) : { ...c, align: a }) : c)) });
  const widths = colWidths(s).map((w) => Math.round(w * 10) / 10);

  const refresh = (keep?: boolean) => {
    const r = refreshBomTable(base, s, getSym, !!keep);
    if (!r) return;
    if (r.conflicts && keep === undefined) {
      setPending(r);
      return;
    }
    setPending(null);
    update(r.shape);
    setNote(refreshMessage(r, !!keep));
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
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(tableTsv(t));
      showToast('Table copied as text.');
    } catch {
      showToast('Could not copy: the browser refused clipboard access.');
    }
  };
  const csv = () => downloadBlob(new Blob(['﻿' + tableCsv(t)], { type: 'text/csv;charset=utf-8' }), t.bom ? 'component-list.csv' : 'table.csv');

  const lab = 'text-[12px] text-slate-500';
  const cellIn = 'w-full min-w-[3.5rem] rounded border border-slate-200 px-1.5 py-0.5 text-[12px] focus:border-blue-400 focus:outline-none';
  const mini = 'rounded px-1 text-[11px] leading-4 text-slate-500 hover:bg-slate-200 hover:text-slate-800 disabled:text-slate-300 disabled:hover:bg-transparent';
  const bom = t.bom;
  const shown = t.rows.map((r, i) => ({ r, i })).filter(({ r }) => rowMatches(r, query));
  const sc = Math.min(sortCol, t.columns.length - 1);
  // A generated cell that differs from its generated value was edited by hand.
  const edited = (i: number, j: number) => {
    const r = t.rows[i];
    const k = t.columns[j].key;
    return !!(k && r.gen && r.gen[k] !== undefined && r.gen[k] !== (r.cells[j] ?? ''));
  };

  return (
    <Modal
      title={bom ? 'Component List (BOM) Table' : 'Table'}
      onClose={close}
      width={860}
      footer={
        <>
          <button className="btn mr-auto" onClick={csv} data-testid="table-csv">
            Export CSV
          </button>
          <button className="btn" onClick={() => void copy()} data-testid="table-copy">
            Copy Table
          </button>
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
        <div className="mb-3 rounded border border-blue-100 bg-blue-50 px-3 py-2 text-[12px] text-slate-700">
          <div className="flex items-start gap-3">
            <div className="flex-1 leading-snug">
              Generated from {bom.scope === 'drawing' ? 'the entire drawing' : `${bom.ids.length} selected object${bom.ids.length === 1 ? '' : 's'}`} (
              {bom.options.mode === 'grouped' ? 'grouped' : 'detailed'}). <b>Refresh BOM</b> re-reads the source components by id and updates the
              generated cells. Rows and columns you added, row order and styling are kept; it asks before replacing cells you edited
              <span className="mx-1 inline-block h-2.5 w-2.5 rounded-sm bg-amber-100 ring-1 ring-amber-300 align-middle" />.
              {note && (
                <div className="mt-1 font-medium text-blue-800" data-testid="table-refresh-note">
                  {note}
                </div>
              )}
            </div>
            <button className="btn shrink-0" onClick={() => refresh()} data-testid="table-refresh">
              Refresh BOM
            </button>
          </div>
          {pending && (
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded border border-amber-300 bg-amber-50 px-2 py-1.5" data-testid="table-refresh-confirm">
              <span className="flex-1">
                {pending.conflicts} cell{pending.conflicts === 1 ? ' you edited has' : 's you edited have'} a new generated value. Replace{' '}
                {pending.conflicts === 1 ? 'it' : 'them'}?
              </span>
              <button className="btn" onClick={() => refresh(false)} data-testid="table-refresh-replace">
                Replace edits
              </button>
              <button className="btn" onClick={() => refresh(true)} data-testid="table-refresh-keep">
                Keep my edits
              </button>
              <button className="btn" onClick={() => setPending(null)} data-testid="table-refresh-cancel">
                Cancel
              </button>
            </div>
          )}
        </div>
      )}
      <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[12px]">
        <input
          type="search"
          className="input w-44 py-1"
          placeholder="Search / filter rows"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          data-testid="table-search"
        />
        {query && (
          <span className="text-slate-500" data-testid="table-search-count">
            {shown.length} of {t.rows.length} rows
          </span>
        )}
        <span className="ml-auto text-slate-500">Sort by</span>
        <select className="input py-1" value={sc} onChange={(e) => setSortCol(Number(e.target.value))} data-testid="table-sort-col">
          {t.columns.map((c, j) => (
            <option key={j} value={j}>
              {c.title || `Column ${j + 1}`}
            </option>
          ))}
        </select>
        <button className="btn" onClick={() => op((x) => sortRows(x, sc, 'asc'))} title="Sort ascending (natural order: R1, R2, R10)" data-testid="table-sort-asc">
          A→Z
        </button>
        <button className="btn" onClick={() => op((x) => sortRows(x, sc, 'desc'))} title="Sort descending" data-testid="table-sort-desc">
          Z→A
        </button>
        <button className="btn" onClick={() => op((x) => insertRow(x, x.table!.rows.length))} data-testid="table-add-row">
          + Row
        </button>
        <button className="btn" disabled={t.columns.length >= 40} onClick={() => op((x) => insertColumn(x, x.table!.columns.length))} data-testid="table-add-col">
          + Column
        </button>
      </div>
      <div className="max-h-[calc(34vh/var(--ui,1))] overflow-auto rounded border border-slate-200" data-testid="table-cells">
        <table className="border-collapse">
          <thead className="sticky top-0 z-[1] bg-slate-50">
            <tr>
              {t.columns.map((c, j) => (
                <th key={j} className="p-1 align-top">
                  <input className={`${cellIn} font-semibold`} value={c.title} onChange={(e) => op((x) => setCell(x, -1, j, e.target.value))} data-testid={`table-title-${j}`} />
                  <div className="mt-0.5 flex items-center gap-1 text-[10.5px] font-normal text-slate-500">
                    <input
                      type="number"
                      min={8}
                      step={5}
                      title="Column width"
                      className="w-14 rounded border border-slate-200 px-1 py-0 text-[11px]"
                      value={widths[j]}
                      onChange={(e) => op((x) => setColumnWidth(x, j, e.target.valueAsNumber))}
                      data-testid={`table-width-${j}`}
                    />
                    <select
                      title="Alignment"
                      className="rounded border border-slate-200 px-0.5 py-0 text-[11px]"
                      value={c.align ?? 'left'}
                      onChange={(e) => setAlign(j, e.target.value as TextAlign)}
                      data-testid={`table-align-${j}`}
                    >
                      <option value="left">Left</option>
                      <option value="center">Center</option>
                      <option value="right">Right</option>
                    </select>
                    <button className={mini} disabled={j === 0} title="Move column left" onClick={() => op((x) => moveColumn(x, j, j - 1))} data-testid={`table-col-left-${j}`}>
                      ◀
                    </button>
                    <button className={mini} disabled={j === t.columns.length - 1} title="Move column right" onClick={() => op((x) => moveColumn(x, j, j + 1))} data-testid={`table-col-right-${j}`}>
                      ▶
                    </button>
                    <button className={mini} disabled={t.columns.length <= 1} title="Delete column" onClick={() => op((x) => deleteColumn(x, j))} data-testid={`table-col-del-${j}`}>
                      ✕
                    </button>
                  </div>
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.map(({ r, i }) => (
              <tr key={i} data-testid={`table-row-${i}`}>
                {r.section ? (
                  <td colSpan={t.columns.length} className="p-1">
                    <input className={`${cellIn} font-semibold`} value={r.cells[0] ?? ''} onChange={(e) => op((x) => setCell(x, i, 0, e.target.value))} data-testid={`table-cell-${i}-0`} />
                  </td>
                ) : (
                  t.columns.map((_, j) => (
                    <td key={j} className="p-1">
                      <input
                        className={`${cellIn} ${edited(i, j) ? 'bg-amber-50 ring-1 ring-amber-300' : ''}`}
                        title={edited(i, j) ? `Edited by hand (generated: "${r.gen![t.columns[j].key!]}")` : undefined}
                        value={r.cells[j] ?? ''}
                        onChange={(e) => op((x) => setCell(x, i, j, e.target.value))}
                        data-testid={`table-cell-${i}-${j}`}
                      />
                    </td>
                  ))
                )}
                <td className="whitespace-nowrap px-1">
                  <button className={mini} disabled={i === 0} title="Move row up" onClick={() => op((x) => moveRow(x, i, i - 1))} data-testid={`table-row-up-${i}`}>
                    ▲
                  </button>
                  <button className={mini} disabled={i === t.rows.length - 1} title="Move row down" onClick={() => op((x) => moveRow(x, i, i + 1))} data-testid={`table-row-down-${i}`}>
                    ▼
                  </button>
                  <button className={mini} title="Insert row below" onClick={() => op((x) => insertRow(x, i + 1))} data-testid={`table-row-add-${i}`}>
                    +
                  </button>
                  <button className={mini} title="Delete row" onClick={() => op((x) => deleteRow(x, i))} data-testid={`table-row-del-${i}`}>
                    ✕
                  </button>
                </td>
              </tr>
            ))}
            {!shown.length && (
              <tr>
                <td colSpan={t.columns.length + 1} className="p-2 text-center text-[12px] text-slate-400">
                  {t.rows.length ? 'No rows match the search.' : 'No rows yet: use + Row.'}
                </td>
              </tr>
            )}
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
          <span className="ml-3 text-slate-500">Cell padding</span>
          <input
            type="number"
            min={0}
            max={40}
            step={0.5}
            className="input w-20 py-1"
            placeholder={`Auto (${Math.round(cellPad(t.style.fontSize) * 10) / 10})`}
            value={t.style.padding ?? ''}
            onChange={(e) => {
              const v = e.target.valueAsNumber;
              const { padding: _p, ...rest } = t.style;
              upTable({ style: Number.isFinite(v) ? { ...rest, padding: Math.min(40, Math.max(0, v)) } : rest });
            }}
            data-testid="table-padding"
          />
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
