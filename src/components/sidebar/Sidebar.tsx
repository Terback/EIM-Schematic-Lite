import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useEditor } from '../../store/editorStore';
import { searchSymbols } from '../../library/search';
import { eimCategory, groupByCategory, standardCategory, useLibraryLists } from '../../library/useLibrary';
import { EIM_CATEGORIES } from '../../library/builtin/symbols';
import { BREADBOARD_CATEGORIES } from '../../library/breadboard/parts';
import { duplicateToMyLibrary, exportSymbol } from '../../library/libraryActions';
import { isReadOnlySymbol } from '../../library/official';
import { SymbolPreview } from '../SymbolPreview';
import { Icon } from '../Icons';
import * as A from '../../editor/actions';
import { deleteCustomSymbol } from '../../library/custom/storage';
import type { SymbolDef } from '../../types';

export const DRAG_MIME = 'application/x-schematic-symbol';

function tooltip(sym: SymbolDef): string {
  const extra = [sym.manufacturer, sym.product, sym.representation && sym.representation !== 'schematic' ? sym.representation : '']
    .filter(Boolean)
    .join(' · ');
  return `${sym.name} (${sym.refPrefix})${extra ? `\n${extra}` : ''}${sym.description ? `\n${sym.description}` : ''}`;
}

/** Per-symbol actions: place, duplicate (read-only symbols), export, delete (My Library). */
function TileMenu({ sym, onClose }: { sym: SymbolDef; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const readOnly = isReadOnlySymbol(sym);
  useEffect(() => {
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose();
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [onClose]);
  const item = (label: string, fn: () => void, danger = false, testId?: string) => (
    <button
      className={`block w-full rounded px-2 py-1 text-left text-[12px] hover:bg-slate-100 ${danger ? 'text-red-600' : 'text-slate-700'}`}
      data-testid={testId}
      onClick={() => {
        onClose();
        fn();
      }}
    >
      {label}
    </button>
  );
  return (
    <div ref={ref} className="absolute right-0 top-5 z-30 w-44 rounded-md border border-slate-200 bg-white p-1 shadow-lg" data-testid="tile-menu">
      {item('Place', () => A.startPlace(sym.id))}
      {readOnly && !sym.physical && item('Duplicate to My Library', () => void duplicateToMyLibrary(sym).catch((e: Error) => useEditor.getState().showToast(e.message)), false, 'tile-duplicate')}
      {item('Export symbol…', () => exportSymbol(sym), false, 'tile-export')}
      {!readOnly &&
        item(
          'Delete from My Library',
          () => window.confirm(`Delete "${sym.name}" from My Library?\nProjects that use it keep their own copy.`) && void deleteCustomSymbol(sym.id),
          true,
          'tile-delete',
        )}
      {readOnly && (
        <p className="px-2 pb-0.5 pt-1 text-[10.5px] leading-tight text-slate-400">
          {sym.library === 'eim' ? 'EIM Library' : sym.physical ? 'Breadboard Library' : 'Standard Library'} symbol (read-only)
        </p>
      )}
    </div>
  );
}

function SymbolTile({ sym, showCategory = false }: { sym: SymbolDef; showCategory?: boolean }) {
  const activeId = useEditor((s) => (s.tool.kind === 'place' ? s.tool.symbolId : null));
  const [menu, setMenu] = useState(false);
  return (
    <div className="group relative" onContextMenu={(e) => (e.preventDefault(), setMenu(true))}>
      <button
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(DRAG_MIME, sym.id);
          e.dataTransfer.effectAllowed = 'copy';
        }}
        onClick={() => A.startPlace(sym.id)}
        title={tooltip(sym)}
        data-testid={`sym-${sym.id}`}
        className={`flex w-full flex-col items-center gap-0.5 rounded-md border px-1 pb-1 pt-1.5 transition-colors ${
          activeId === sym.id ? 'border-blue-400 bg-blue-50' : 'border-transparent hover:border-slate-200 hover:bg-slate-50'
        }`}
      >
        <SymbolPreview sym={sym} size={38} />
        <span className="w-full truncate text-center text-[10.5px] leading-tight text-slate-600">{sym.name}</span>
        {showCategory && (
          <span className="w-full truncate text-center text-[9.5px] leading-tight text-slate-400">
            {sym.library === 'eim' ? `EIM · ${sym.category}` : sym.category}
          </span>
        )}
      </button>
      <button
        className={`absolute right-0.5 top-0.5 rounded bg-white/90 px-0.5 text-slate-400 shadow-sm hover:text-slate-800 ${menu ? 'block' : 'hidden group-hover:block'}`}
        title="Symbol actions"
        aria-label={`Actions for ${sym.name}`}
        data-testid={`sym-menu-${sym.id}`}
        onClick={() => setMenu((m) => !m)}
      >
        <Icon.More />
      </button>
      {menu && <TileMenu sym={sym} onClose={() => setMenu(false)} />}
    </div>
  );
}

function Section({ title, children, defaultOpen = true, grid = true, testId }: { title: string; children: ReactNode; defaultOpen?: boolean; grid?: boolean; testId?: string }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="px-2 py-0.5" data-testid={testId}>
      <button
        className="flex w-full items-center justify-between px-1 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 hover:text-slate-800"
        onClick={() => setOpen((o) => !o)}
      >
        {title}
        <span className={`transition-transform ${open ? 'rotate-90' : ''}`}>
          <Icon.ChevronRight />
        </span>
      </button>
      {open && (grid ? <div className="grid grid-cols-3 gap-0.5 pb-1 pt-0.5">{children}</div> : children)}
    </div>
  );
}

/** Collapsible top-level library group (Standard Library, EIM Library, My Library). */
function LibraryGroup({ title, actions, children, testId }: { title: string; actions?: ReactNode; children: ReactNode; testId?: string }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <div className="sticky top-0 z-10 flex items-center justify-between border-y border-slate-200 bg-slate-50 px-1.5 py-1" data-testid={testId}>
        <button
          className="flex flex-1 items-center gap-1 rounded px-1 py-0.5 text-left text-[12px] font-semibold text-slate-700 hover:bg-slate-100"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          data-testid={testId && `${testId}-toggle`}
        >
          <span className={`text-slate-400 transition-transform ${open ? 'rotate-90' : ''}`}>
            <Icon.ChevronRight />
          </span>
          {title}
        </button>
        <div className="flex items-center gap-1">{actions}</div>
      </div>
      {open && children}
    </>
  );
}

export function Sidebar() {
  const open = useEditor((s) => s.sidebarOpen);
  const toggle = useEditor((s) => s.toggleSidebar);
  const recent = useEditor((s) => s.recent);
  const getSym = useEditor((s) => s.getSym);
  const setDialog = useEditor((s) => s.setDialog);
  const warnings = useEditor((s) => s.libraryWarnings);
  const [q, setQ] = useState('');
  const [showWarnings, setShowWarnings] = useState(false);
  const { standard, breadboard, eim, mine, all } = useLibraryLists();

  const results = useMemo(() => (q.trim() ? searchSymbols(q, all) : null), [q, all]);
  const recentSyms = recent.map((id) => all.find((s) => s.id === id)).filter((s): s is SymbolDef => !!s);
  const standardGroups = useMemo(() => groupByCategory(standard, standardCategory), [standard]);
  const breadboardGroups = useMemo(() => groupByCategory(breadboard, (s) => s.category, BREADBOARD_CATEGORIES), [breadboard]);
  const eimGroups = useMemo(() => groupByCategory(eim, eimCategory, EIM_CATEGORIES), [eim]);
  const myGroups = useMemo(() => groupByCategory(mine), [mine]);

  if (!open) {
    return (
      <div className="flex w-9 shrink-0 flex-col items-center border-r border-slate-200 bg-white pt-2">
        <button className="rounded p-1.5 text-slate-500 hover:bg-slate-100" onClick={toggle} title="Show library">
          <Icon.ChevronRight />
        </button>
      </div>
    );
  }

  const smallBtn = 'rounded px-1.5 py-0.5 text-[11px] text-blue-700 hover:bg-blue-50';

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
          <div className="p-2" data-testid="search-results">
            {results.length ? (
              <div className="grid grid-cols-3 gap-0.5">
                {results.map((s) => (
                  <SymbolTile key={s.id} sym={s} showCategory />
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

            <LibraryGroup
              title="Standard Library"
              testId="lib-standard"
              actions={
                warnings.length > 0 && (
                  <button
                    className="rounded px-1 text-[11px] text-amber-700 hover:bg-amber-50"
                    title="Some library symbols could not be loaded"
                    onClick={() => setShowWarnings((v) => !v)}
                    data-testid="lib-warnings-btn"
                  >
                    ⚠ {warnings.length}
                  </button>
                )
              }
            >
              {showWarnings && warnings.length > 0 && (
                <div className="mx-2 my-1 rounded-md bg-amber-50 p-2 text-[11px] leading-snug text-amber-900" data-testid="lib-warnings">
                  <p className="mb-1 font-medium">Not loaded (the rest of the app works normally):</p>
                  <ul className="list-disc space-y-0.5 pl-4">
                    {warnings.slice(0, 20).map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}
              {standardGroups.map(([cat, syms]) => (
                <Section key={cat} title={cat} testId={`cat-${cat}`}>
                  {syms.map((s) => (
                    <SymbolTile key={s.id} sym={s} />
                  ))}
                </Section>
              ))}
            </LibraryGroup>

            <LibraryGroup title="Breadboard Library" testId="lib-breadboard">
              {breadboardGroups.map(([cat, syms]) => (
                <Section key={cat} title={cat} testId={`bbcat-${cat}`}>
                  {syms.map((s) => (
                    <SymbolTile key={s.id} sym={s} />
                  ))}
                </Section>
              ))}
            </LibraryGroup>

            <LibraryGroup title="EIM Library" testId="lib-eim">
              {eimGroups.map(([cat, syms]) => (
                <Section key={cat} title={cat} testId={`eimcat-${cat}`}>
                  {syms.map((s) => (
                    <SymbolTile key={s.id} sym={s} />
                  ))}
                </Section>
              ))}
              {!eim.length && <p className="px-3 py-2 text-[11.5px] leading-snug text-slate-400">No EIM products loaded.</p>}
            </LibraryGroup>

            <LibraryGroup
              title="My Library"
              testId="lib-mine"
              actions={
                <>
                  <button className={smallBtn} onClick={() => setDialog({ type: 'library-import' })} data-testid="lib-import" title="Import .symbol.json or .library.json">
                    Import…
                  </button>
                  <button className={smallBtn} onClick={() => setDialog({ type: 'library-export' })} data-testid="lib-export" disabled={!mine.length} title="Export as .library.json">
                    Export…
                  </button>
                </>
              }
            >
              {myGroups.map(([cat, syms]) => (
                <Section key={cat} title={cat} testId={`mycat-${cat}`}>
                  {syms.map((s) => (
                    <SymbolTile key={s.id} sym={s} />
                  ))}
                </Section>
              ))}
              {!mine.length && (
                <p className="px-3 py-2 text-[11.5px] leading-snug text-slate-400">
                  No symbols yet. Import an SVG, build an IC, duplicate a library symbol, or import a library file.
                </p>
              )}
            </LibraryGroup>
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
