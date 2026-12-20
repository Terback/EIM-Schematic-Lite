import { useMemo, useState } from 'react';
import { useEditor } from '../../store/editorStore';
import type { BomFilter, BomOptions, BomSource } from '../../types';
import { BOM_COLUMN_TITLES, DEFAULT_BOM_OPTIONS, buildBom, toCsv, toTsv } from '../../editor/bom/bom';
import { bomSelectionIds, insertBomTable } from '../../editor/bom/bomActions';
import { downloadBlob } from '../../persistence/projectFiles';
import { Modal } from './Modal';

/** Options of the last BOM in this session (the next preview starts from them). */
let lastOptions: BomOptions = DEFAULT_BOM_OPTIONS;

const FILTERS: { id: BomFilter; label: string }[] = [
  { id: 'all', label: 'All Components' },
  { id: 'schematic', label: 'Schematic Only' },
  { id: 'physical', label: 'Physical / Breadboard Only' },
  { id: 'separate', label: 'Separate by View' },
];

const INCLUDE: { id: 'boards' | 'instruments' | 'breadboards' | 'jumpers'; label: string }[] = [
  { id: 'boards', label: 'Development boards & modules' },
  { id: 'instruments', label: 'Instruments' },
  { id: 'breadboards', label: 'Breadboards' },
  { id: 'jumpers', label: 'Jumper wires' },
];

/**
 * v0.9.6 Generate Component List (BOM): a read-only preview of the selection or the whole drawing
 * with filters, then Insert Table to Canvas, Export CSV or Copy Table. Nothing in the drawing
 * changes until the table is inserted (one undo step).
 */
export function BomDialog({ scope: initial }: { scope: 'selection' | 'drawing' }) {
  const doc = useEditor((s) => s.doc);
  const getSym = useEditor((s) => s.getSym);
  const setDialog = useEditor((s) => s.setDialog);
  const showToast = useEditor((s) => s.showToast);
  const [selIds] = useState(bomSelectionIds);
  const [scope, setScope] = useState<'selection' | 'drawing'>(selIds.length ? initial : 'drawing');
  const [o, setO] = useState<BomOptions>(lastOptions);
  const source: BomSource = useMemo(() => ({ scope, ids: scope === 'selection' ? selIds : [], options: o }), [scope, selIds, o]);
  const bom = useMemo(() => buildBom(doc, source, getSym), [doc, source, getSym]);
  const titles = bom.cols.map((k) => BOM_COLUMN_TITLES[k]);
  const lines = bom.rows.filter((r) => !r.section).length;
  const set = (p: Partial<BomOptions>) => {
    const n = { ...o, ...p };
    lastOptions = n;
    setO(n);
  };
  const close = () => setDialog(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(toTsv(titles, bom.rows));
      showToast('Component list copied (paste into a spreadsheet or document)');
    } catch {
      showToast('Copy failed: the browser did not allow clipboard access');
    }
  };
  const csv = () => {
    downloadBlob(new Blob(['﻿' + toCsv(titles, bom.rows)], { type: 'text/csv;charset=utf-8' }), 'component-list.csv');
    showToast('Component list exported as CSV');
  };
  const insert = () => {
    setDialog(null);
    insertBomTable(source);
  };
  const seg = (on: boolean) => `rounded px-2 py-1 text-[12px] ${on ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`;
  const none = bom.rows.length === 0;

  return (
    <Modal
      title="Generate Component List (BOM)"
      onClose={close}
      width={720}
      footer={
        <>
          <button className="btn" onClick={close} data-testid="bom-cancel">
            Cancel
          </button>
          <button className="btn" disabled={none} onClick={() => void copy()} data-testid="bom-copy">
            Copy Table
          </button>
          <button className="btn" disabled={none} onClick={csv} data-testid="bom-csv">
            Export CSV
          </button>
          <button className="btn-primary" disabled={none} onClick={insert} data-testid="bom-insert">
            Insert Table to Canvas
          </button>
        </>
      }
    >
      <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 text-[12.5px] text-slate-700">
        <span className="text-slate-500">Source</span>
        <div className="flex gap-1">
          <button className={seg(scope === 'selection')} disabled={!selIds.length} onClick={() => setScope('selection')} data-testid="bom-scope-selection">
            Selection ({selIds.length})
          </button>
          <button className={seg(scope === 'drawing')} onClick={() => setScope('drawing')} data-testid="bom-scope-drawing">
            Entire drawing
          </button>
        </div>
        <span className="text-slate-500">Show</span>
        <div className="flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <button key={f.id} className={seg(o.filter === f.id)} onClick={() => set({ filter: f.id })} data-testid={`bom-filter-${f.id}`}>
              {f.label}
            </button>
          ))}
        </div>
        <span className="text-slate-500">Layout</span>
        <div className="flex gap-1">
          <button className={seg(o.mode === 'grouped')} onClick={() => set({ mode: 'grouped' })} data-testid="bom-mode-grouped">
            Grouped BOM
          </button>
          <button className={seg(o.mode === 'detailed')} onClick={() => set({ mode: 'detailed' })} data-testid="bom-mode-detailed">
            Detailed List
          </button>
        </div>
        <span className="text-slate-500">Include</span>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {INCLUDE.map((c) => (
            <label key={c.id} className="flex items-center gap-1.5">
              <input type="checkbox" checked={o[c.id]} onChange={(e) => set({ [c.id]: e.target.checked })} data-testid={`bom-inc-${c.id}`} />
              {c.label}
            </label>
          ))}
        </div>
      </div>
      <div className="mt-3 max-h-[calc(38vh/var(--ui,1))] overflow-auto rounded border border-slate-200" data-testid="bom-preview">
        {none ? (
          <p className="p-4 text-center text-[12.5px] text-slate-500">No components to list with these settings.</p>
        ) : (
          <table className="w-full border-collapse text-[12px]">
            <thead className="sticky top-0 bg-slate-100">
              <tr>
                {titles.map((t, i) => (
                  <th key={i} className="border-b border-slate-200 px-2 py-1 text-left font-semibold text-slate-700">
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {bom.rows.map((r, i) =>
                r.section ? (
                  <tr key={i} className="bg-slate-50">
                    <td colSpan={titles.length} className="border-b border-slate-200 px-2 py-1 font-semibold text-slate-700">
                      {r.cells[0]}
                    </td>
                  </tr>
                ) : (
                  <tr key={i} data-testid="bom-row">
                    {r.cells.map((c, j) => (
                      <td key={j} className="border-b border-slate-100 px-2 py-1 text-slate-700">
                        {c}
                      </td>
                    ))}
                  </tr>
                ),
              )}
            </tbody>
          </table>
        )}
      </div>
      <p className="mt-2 text-[11.5px] leading-snug text-slate-500" data-testid="bom-summary">
        {bom.count} item{bom.count === 1 ? '' : 's'} in {lines} line{lines === 1 ? '' : 's'}. Values are read from each component as configured; missing
        information is left blank. Power symbols, wires, junctions, text and annotations are not counted.
      </p>
    </Modal>
  );
}
