import { useEffect, useMemo, useRef, useState } from 'react';
import { useEditor } from '../../store/editorStore';
import { POWER_CATEGORY } from '../../library/builtin/symbols';
import { useLibraryLists } from '../../library/useLibrary';
import { searchSymbols } from '../../library/search';
import { SymbolPreview } from '../SymbolPreview';
import { Modal } from './Modal';
import * as A from '../../editor/actions';
import type { SymbolDef } from '../../types';

/** A / P: searchable component chooser. Enter places the highlighted symbol at the cursor. */
export function AddComponentDialog({ category }: { category?: string }) {
  const setDialog = useEditor((s) => s.setDialog);
  const recent = useEditor((s) => s.recent);
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const { all } = useLibraryLists();
  const results = useMemo(() => {
    const base = category ? all.filter((s) => s.category === category) : all;
    if (q.trim()) return searchSymbols(q, base);
    // Recently used first when no query.
    const rec = recent.map((id) => base.find((s) => s.id === id)).filter((s): s is SymbolDef => !!s);
    return [...rec, ...base.filter((s) => !rec.includes(s))];
  }, [q, all, category, recent]);

  useEffect(() => setIdx(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${idx}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [idx]);

  const close = () => setDialog(null);
  const choose = (s: SymbolDef | undefined) => {
    if (!s) return;
    close();
    A.startPlace(s.id);
  };
  const current = results[idx];

  return (
    <Modal title={category ? `Add ${category === POWER_CATEGORY ? 'Power Symbol' : category}` : 'Add Component'} onClose={close} width={560}>
      <input
        autoFocus
        className="input mb-3"
        placeholder="Search by name, prefix or keyword (e.g. resistor, led, 555, gnd)…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        data-testid="add-search"
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setIdx((i) => Math.min(results.length - 1, i + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setIdx((i) => Math.max(0, i - 1));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            choose(current);
          }
        }}
      />
      <div className="flex gap-3" style={{ height: 300 }}>
        <div ref={listRef} className="min-w-0 flex-1 overflow-y-auto rounded-md border border-slate-200">
          {results.map((s, i) => (
            <button
              key={s.id}
              data-idx={i}
              className={`flex w-full items-center gap-2 px-2 py-1 text-left ${i === idx ? 'bg-blue-600 text-white' : 'hover:bg-slate-100'}`}
              onMouseEnter={() => setIdx(i)}
              onClick={() => choose(s)}
            >
              <span className="flex-1 truncate">{s.name}</span>
              <span className={`text-[11px] ${i === idx ? 'text-blue-100' : 'text-slate-400'}`}>
                {s.library === 'eim' ? `EIM · ${s.category}` : s.physical ? `Breadboard · ${s.category}` : s.category}
              </span>
            </button>
          ))}
          {!results.length && <p className="p-4 text-center text-slate-400">No matches</p>}
        </div>
        <div className="flex w-44 flex-col items-center justify-center rounded-md border border-slate-200 bg-slate-50 p-2">
          {current ? (
            <>
              <SymbolPreview sym={current} size={120} />
              <div className="mt-2 text-center text-[12px] font-medium">{current.name}</div>
              <div className="text-[11px] text-slate-500">
                {current.refPrefix} · {current.defaultValue || '—'}
              </div>
            </>
          ) : null}
        </div>
      </div>
      <p className="mt-2 text-[11.5px] text-slate-500">
        <kbd className="kbd">↑</kbd> <kbd className="kbd">↓</kbd> choose · <kbd className="kbd">Enter</kbd> place · then{' '}
        <kbd className="kbd">R</kbd> rotate, click to drop, <kbd className="kbd">Esc</kbd> when done
      </p>
    </Modal>
  );
}
