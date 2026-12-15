import { useEffect, useRef, useState, type ReactNode } from 'react';
import { insertBlankTable } from '../../editor/table/tableActions';

const GRID_COLS = 8;
const GRID_ROWS = 8;

/**
 * v0.9.6 toolbar "Insert Table": pick columns × rows on a small grid (as in word processors) or
 * type them, and a blank table (header row + the rows) is placed at the view centre, selected.
 * It is the same Table Object as a generated Component List.
 */
export function InsertTable({ button }: { button: (p: { open: boolean; toggle: () => void }) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState<{ r: number; c: number } | null>(null);
  const [rows, setRows] = useState(3);
  const [cols, setCols] = useState(3);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc, true);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc, true);
    };
  }, [open]);
  const insert = (r: number, c: number) => {
    setOpen(false);
    insertBlankTable(r, c);
  };
  const okRows = Number.isInteger(rows) && rows >= 0 && rows <= 200;
  const okCols = Number.isInteger(cols) && cols >= 1 && cols <= 40;
  return (
    <div className="relative" ref={ref}>
      {button({ open, toggle: () => (setHover(null), setOpen((v) => !v)) })}
      {open && (
        <div className="absolute left-0 top-[calc(100%+6px)] z-40 w-[214px] rounded-lg border border-slate-200 bg-white p-2.5 shadow-xl" data-testid="table-insert-popup">
          <div className="mb-1.5 text-[12px] text-slate-600" data-testid="table-insert-label">
            {hover ? `${hover.c} × ${hover.r} table (columns × rows)` : 'Insert Table'}
          </div>
          <div className="grid w-fit gap-[3px]" style={{ gridTemplateColumns: `repeat(${GRID_COLS}, 20px)` }} onPointerLeave={() => setHover(null)}>
            {Array.from({ length: GRID_ROWS * GRID_COLS }, (_, k) => {
              const r = Math.floor(k / GRID_COLS) + 1;
              const c = (k % GRID_COLS) + 1;
              const on = !!hover && r <= hover.r && c <= hover.c;
              return (
                <button
                  key={k}
                  aria-label={`${c} columns × ${r} rows`}
                  className={`h-[20px] w-[20px] rounded-[2px] border ${on ? 'border-blue-500 bg-blue-100' : 'border-slate-300 bg-white'}`}
                  onPointerEnter={() => setHover({ r, c })}
                  onClick={() => insert(r, c)}
                  data-testid={`table-grid-${r}-${c}`}
                />
              );
            })}
          </div>
          <p className="mt-1.5 text-[10.5px] leading-snug text-slate-400">Rows are data rows; a header row is added.</p>
          <div className="mt-2 flex items-center gap-1.5 border-t border-slate-100 pt-2 text-[12px] text-slate-600">
            <label className="flex items-center gap-1">
              Cols
              <input
                type="number"
                min={1}
                max={40}
                className="input w-12 px-1 py-0.5"
                value={Number.isFinite(cols) ? cols : ''}
                onChange={(e) => setCols(e.target.valueAsNumber)}
                data-testid="table-insert-cols"
              />
            </label>
            <label className="flex items-center gap-1">
              Rows
              <input
                type="number"
                min={0}
                max={200}
                className="input w-12 px-1 py-0.5"
                value={Number.isFinite(rows) ? rows : ''}
                onChange={(e) => setRows(e.target.valueAsNumber)}
                data-testid="table-insert-rows"
              />
            </label>
            <button className="btn-primary ml-auto px-2 py-0.5" disabled={!okRows || !okCols} onClick={() => insert(rows, cols)} data-testid="table-insert-ok">
              Insert
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
