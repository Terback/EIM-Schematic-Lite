import { useMemo, useState } from 'react';
import { useEditor } from '../../store/editorStore';
import { BUILTIN_SYMBOLS, CATEGORIES } from '../../library/builtin/symbols';
import { searchSymbols } from '../../library/search';
import { SymbolPreview } from '../SymbolPreview';
import { Icon } from '../Icons';
import * as A from '../../editor/actions';
import { deleteCustomSymbol } from '../../library/custom/storage';
import type { SymbolDef } from '../../types';

export const DRAG_MIME = 'application/x-schematic-symbol';

function SymbolTile({ sym, onDelete }: { sym: SymbolDef; onDelete?: () => void }) {
  const activeId = useEditor((s) => (s.tool.kind === 'place' ? s.tool.symbolId : null));
  return (
    <div className="group relative">
      <button
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(DRAG_MIME, sym.id);
          e.dataTransfer.effectAllowed = 'copy';
        }}
        onClick={() => A.startPlace(sym.id)}
        title={`${sym.name} (${sym.refPrefix})`}
        data-testid={`sym-${sym.id}`}
        className={`flex w-full flex-col items-center gap-0.5 rounded-md border px-1 pb-1 pt-1.5 transition-colors ${
          activeId === sym.id ? 'border-blue-400 bg-blue-50' : 'border-transparent hover:border-slate-200 hover:bg-slate-50'
        }`}
      >
        <SymbolPreview sym={sym} size={38} />
        <span className="w-full truncate text-center text-[10.5px] leading-tight text-slate-600">{sym.name}</span>
      </button>
      {onDelete && (
        <button
          className="absolute right-0.5 top-0.5 hidden rounded bg-white/90 p-0.5 text-slate-400 shadow hover:text-red-600 group-hover:block"
          title="Delete from library"
          onClick={() => window.confirm(`Delete "${sym.name}" from your library?`) && onDelete()}
        >
          <Icon.Trash />
        </button>
      )}
    </div>
  );
}

function Section({ title, children, defaultOpen = true }: { title: string; children: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-slate-100 px-2 py-1.5">
      <button
        className="flex w-full items-center justify-between px-1 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 hover:text-slate-800"
        onClick={() => setOpen((o) => !o)}
      >
        {title}
        <span className={`transition-transform ${open ? 'rotate-90' : ''}`}>
          <Icon.ChevronRight />
        </span>
      </button>
      {open && <div className="grid grid-cols-3 gap-0.5 pt-0.5">{children}</div>}
    </div>
  );
}

export function Sidebar() {
  const open = useEditor((s) => s.sidebarOpen);
  const toggle = useEditor((s) => s.toggleSidebar);
  const recent = useEditor((s) => s.recent);
  const custom = useEditor((s) => s.customLibrary);
  const getSym = useEditor((s) => s.getSym);
  const setDialog = useEditor((s) => s.setDialog);
  const [q, setQ] = useState('');

  const customList = useMemo(() => Object.values(custom).sort((a, b) => a.name.localeCompare(b.name)), [custom]);
  const all = useMemo(() => [...BUILTIN_SYMBOLS, ...customList], [customList]);
  const results = useMemo(() => (q.trim() ? searchSymbols(q, all) : null), [q, all]);
  const recentSyms = recent.map((id) => all.find((s) => s.id === id)).filter((s): s is SymbolDef => !!s);

  if (!open) {
    return (
      <div className="flex w-9 shrink-0 flex-col items-center border-r border-slate-200 bg-white pt-2">
        <button className="rounded p-1.5 text-slate-500 hover:bg-slate-100" onClick={toggle} title="Show library">
          <Icon.ChevronRight />
        </button>
      </div>
    );
  }

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-slate-200 bg-white" data-testid="sidebar">
      <div className="flex items-center gap-1 border-b border-slate-200 p-2">
        <div className="relative flex-1">
          <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-slate-400">
            <Icon.Search />
          </span>
          <input
            className="input pl-7"
            placeholder="Search components"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setQ('');
                (e.target as HTMLInputElement).blur();
              }
              if (e.key === 'Enter' && results?.[0]) {
                A.startPlace(results[0].id);
                (e.target as HTMLInputElement).blur();
              }
            }}
            data-testid="sidebar-search"
          />
        </div>
        <button className="rounded p-1.5 text-slate-500 hover:bg-slate-100" onClick={toggle} title="Hide library">
          <Icon.ChevronLeft />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {results ? (
          <div className="p-2">
            {results.length ? (
              <div className="grid grid-cols-3 gap-0.5">
                {results.map((s) => (
                  <SymbolTile key={s.id} sym={s} />
                ))}
              </div>
            ) : (
              <p className="px-1 py-4 text-center text-slate-400">No matches</p>
            )}
          </div>
        ) : (
          <>
            {recentSyms.length > 0 && (
              <Section title="Recent">
                {recentSyms.slice(0, 6).map((s) => (
                  <SymbolTile key={s.id} sym={getSym(s.id)} />
                ))}
              </Section>
            )}
            {CATEGORIES.map((cat) => (
              <Section key={cat} title={cat}>
                {BUILTIN_SYMBOLS.filter((s) => s.category === cat).map((s) => (
                  <SymbolTile key={s.id} sym={s} />
                ))}
              </Section>
            ))}
            <Section title="Custom">
              {customList.map((s) => (
                <SymbolTile key={s.id} sym={s} onDelete={() => void deleteCustomSymbol(s.id)} />
              ))}
              {!customList.length && <p className="col-span-3 px-1 py-1 text-[11.5px] text-slate-400">No custom symbols yet.</p>}
            </Section>
          </>
        )}
      </div>

      <div className="grid grid-cols-2 gap-1.5 border-t border-slate-200 p-2">
        <button className="btn gap-1 whitespace-nowrap px-1.5 text-[12px]" onClick={() => setDialog({ type: 'import-svg' })}>
          <Icon.Upload /> Import SVG
        </button>
        <button className="btn gap-1 whitespace-nowrap px-1.5 text-[12px]" onClick={() => setDialog({ type: 'ic' })}>
          <Icon.Chip /> IC Builder
        </button>
      </div>
    </aside>
  );
}
