import { HEADER_MAX_PER_ROW, HEADER_PRESETS, type HeaderRows } from '../../library/builtin/pinHeader';

export interface HeaderDraft {
  rows: HeaderRows;
  perRow: number;
  names: string[];
  numbers: boolean;
}

/** v0.9.9 Properties section of the configurable Pin Header / Connector. */
export function HeaderFields({ draft, onChange }: { draft: HeaderDraft; onChange: (d: HeaderDraft) => void }) {
  const preset = HEADER_PRESETS.some((p) => p.rows === draft.rows && p.perRow === draft.perRow) ? `${draft.rows}x${draft.perRow}` : 'custom';
  const total = draft.rows * draft.perRow;
  const setName = (i: number, v: string) => {
    const names = [...draft.names];
    while (names.length <= i) names.push('');
    names[i] = v;
    onChange({ ...draft, names });
  };
  return (
    <div className="col-span-2 space-y-2 rounded-md border border-slate-200 p-2" data-testid="props-header">
      <div className="flex flex-wrap items-center gap-2">
        <label className="label mb-0" htmlFor="props-header-preset">
          Pins
        </label>
        <select
          id="props-header-preset"
          className="input w-24"
          value={preset}
          onChange={(e) => {
            const p = HEADER_PRESETS.find((q) => `${q.rows}x${q.perRow}` === e.target.value);
            if (p) onChange({ ...draft, rows: p.rows, perRow: p.perRow });
          }}
          data-testid="props-header-preset"
        >
          {HEADER_PRESETS.map((p) => (
            <option key={`${p.rows}x${p.perRow}`} value={`${p.rows}x${p.perRow}`}>
              {p.rows}x{p.perRow}
            </option>
          ))}
          <option value="custom">Custom</option>
        </select>
        <select
          className="input w-28"
          value={draft.rows}
          onChange={(e) => onChange({ ...draft, rows: Number(e.target.value) as HeaderRows })}
          aria-label="Rows"
          data-testid="props-header-rows"
        >
          <option value={1}>Single row</option>
          <option value={2}>Double row</option>
        </select>
        <label className="flex items-center gap-1 text-[12px] text-slate-600">
          per row
          <input
            type="number"
            className="input w-14"
            min={1}
            max={HEADER_MAX_PER_ROW}
            value={draft.perRow}
            onChange={(e) => {
              const n = Math.round(Number(e.target.value));
              if (Number.isFinite(n) && n >= 1 && n <= HEADER_MAX_PER_ROW) onChange({ ...draft, perRow: n });
            }}
            data-testid="props-header-per-row"
          />
        </label>
      </div>
      <label className="flex items-center gap-1.5 text-[12px] text-slate-600">
        <input type="checkbox" checked={draft.numbers} onChange={(e) => onChange({ ...draft, numbers: e.target.checked })} data-testid="props-header-numbers" /> Show pin
        numbers
      </label>
      <div>
        <div className="label">Pin names (optional)</div>
        <div className={`grid max-h-40 gap-1 overflow-y-auto pr-1 ${draft.rows === 2 ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {Array.from({ length: total }, (_, i) => (
            <label key={i} className="flex items-center gap-1.5 text-[11.5px] text-slate-500">
              <span className="w-5 shrink-0 text-right tabular-nums">{i + 1}</span>
              <input
                className="input h-7 py-0 text-[12px]"
                maxLength={24}
                value={draft.names[i] ?? ''}
                onChange={(e) => setName(i, e.target.value)}
                data-testid={`props-header-name-${i + 1}`}
              />
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}
