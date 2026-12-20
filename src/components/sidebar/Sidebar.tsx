import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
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
import { IMAGE_ACCEPT } from '../../editor/images/loadImage';
import { insertImageFile } from '../../editor/images/imageActions';
import { storageKey } from '../../persistence/storageKeys';

// v0.9.7 resizable sidebar: width in CSS px, remembered per browser (never in projects).
const WIDTH_KEY = storageKey('sidebar-width');
export const SIDEBAR_DEFAULT_W = 300;
export const SIDEBAR_MIN_W = 200;
export const SIDEBAR_MAX_W = 520;
/** Clamp a width; the canvas always keeps at least 360 px (and half the window). */
function clampWidth(w: number): number {
  const room = typeof window === 'undefined' ? SIDEBAR_MAX_W : Math.max(SIDEBAR_MIN_W, Math.min(window.innerWidth / 2, window.innerWidth - 360));
  return Math.round(Math.max(SIDEBAR_MIN_W, Math.min(SIDEBAR_MAX_W, room, w)));
}
function readWidth(): number {
  try {
    const v = Number(localStorage.getItem(WIDTH_KEY));
    return Number.isFinite(v) && v > 0 ? clampWidth(v) : SIDEBAR_DEFAULT_W;
  } catch {
    return SIDEBAR_DEFAULT_W;
  }
}
function saveWidth(w: number) {
  try {
    if (w === SIDEBAR_DEFAULT_W) localStorage.removeItem(WIDTH_KEY);
    else localStorage.setItem(WIDTH_KEY, String(w));
  } catch {
    /* storage unavailable: the width just isn't remembered */
  }
}

// v0.9.8 Library Display Size: tile icon / name size, remembered per browser (never in projects).
const SIZE_KEY = storageKey('library-size');
export type LibrarySize = 'compact' | 'standard' | 'large';
/** icon px, name px, grid column minimum px (Standard and Large give 3 columns at 300 px). */
export const LIBRARY_SIZES: Record<LibrarySize, { label: string; icon: number; name: number; col: number }> = {
  compact: { label: 'Compact', icon: 44, name: 10, col: 60 },
  standard: { label: 'Standard', icon: 60, name: 13, col: 80 },
  large: { label: 'Large', icon: 72, name: 15, col: 86 },
};
function readSize(): LibrarySize {
  try {
    const v = localStorage.getItem(SIZE_KEY);
    return v === 'compact' || v === 'large' ? v : 'standard';
  } catch {
    return 'standard';
  }
}
function saveSize(s: LibrarySize) {
  try {
    if (s === 'standard') localStorage.removeItem(SIZE_KEY);
    else localStorage.setItem(SIZE_KEY, s);
  } catch {
    /* storage unavailable */
  }
}
const SizeContext = createContext<LibrarySize>('standard');
function useTileGrid(): { className: string; style: CSSProperties } {
  const { col } = LIBRARY_SIZES[useContext(SizeContext)];
  return { className: 'grid gap-0.5', style: { gridTemplateColumns: `repeat(auto-fill, minmax(${col}px, 1fr))` } };
}

/** Compact Library Display Size control (popover with three options). */
function LibrarySizeControl({ size, onSize }: { size: LibrarySize; onSize: (s: LibrarySize) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button
        className={`rounded p-1.5 text-slate-500 hover:bg-slate-100 ${open ? 'bg-slate-100' : ''}`}
        onClick={() => setOpen((o) => !o)}
        title="Library display size"
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="lib-size-btn"
      >
        <Icon.Grid />
      </button>
      {open && (
        <div className="absolute right-0 top-[calc(100%+4px)] z-30 w-36 rounded-md border border-slate-200 bg-white p-1 shadow-lg" role="menu">
          <div className="px-2 pb-1 pt-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Display size</div>
          {(Object.keys(LIBRARY_SIZES) as LibrarySize[]).map((k) => (
            <button
              key={k}
              role="menuitemradio"
              aria-checked={size === k}
              className={`flex w-full items-center justify-between rounded px-2 py-1 text-left text-[13px] hover:bg-slate-100 ${size === k ? 'font-semibold text-blue-700' : 'text-slate-700'}`}
              onClick={() => {
                onSize(k);
                setOpen(false);
              }}
              data-testid={`lib-size-${k}`}
            >
              {LIBRARY_SIZES[k].label}
              {size === k && <span aria-hidden>✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Draggable divider on the sidebar's right edge (VS Code style): drag to resize, double-click to
 * reset, arrow keys when focused. The canvas follows through its ResizeObserver; drawing
 * coordinates and zoom are unchanged.
 */
function SidebarResizer({ width, onWidth }: { width: number; onWidth: (w: number, save: boolean) => void }) {
  const drag = useRef<{ x: number; w: number } | null>(null);
  const [active, setActive] = useState(false);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize library"
      aria-valuemin={SIDEBAR_MIN_W}
      aria-valuemax={SIDEBAR_MAX_W}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize the library (double-click: default width)"
      className="group absolute -right-[3px] top-0 z-20 h-full w-[7px] cursor-col-resize touch-none outline-none"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, w: width };
        setActive(true);
      }}
      onPointerMove={(e) => drag.current && onWidth(clampWidth(drag.current.w + e.clientX - drag.current.x), false)}
      onPointerUp={(e) => {
        if (!drag.current) return;
        onWidth(clampWidth(drag.current.w + e.clientX - drag.current.x), true);
        drag.current = null;
        setActive(false);
      }}
      onPointerCancel={() => {
        drag.current = null;
        setActive(false);
      }}
      onDoubleClick={() => onWidth(clampWidth(SIDEBAR_DEFAULT_W), true)}
      onKeyDown={(e) => {
        const d = e.key === 'ArrowLeft' ? -16 : e.key === 'ArrowRight' ? 16 : 0;
        if (!d) return;
        e.preventDefault();
        e.stopPropagation();
        onWidth(clampWidth(width + d), true);
      }}
      data-testid="sidebar-resizer"
    >
      <div className={`mx-auto h-full w-[2px] transition-colors ${active ? 'bg-blue-500' : 'group-hover:bg-blue-400 group-focus-visible:bg-blue-400'}`} />
    </div>
  );
}

/** Tiles reflow: as many ~80 px columns as the sidebar width allows. */

export const DRAG_MIME = 'application/x-schematic-symbol';

function tooltip(sym: SymbolDef): string {
  const extra = [sym.manufacturer, sym.product, sym.representation && sym.representation !== 'schematic' ? sym.representation : '']
    .filter(Boolean)
    .join(' · ');
  return `${sym.name} (${sym.refPrefix})${extra ? `\n${extra}` : ''}${sym.description ? `\n${sym.description}` : ''}`;
}

/** Where a tile menu opens: below-right of this rectangle (the ⋯ button or the click point). */
type MenuAnchor = { left: number; top: number; right: number; bottom: number };
const EDGE = 8;

/**
 * Per-symbol actions: place, duplicate (read-only symbols), export, delete (My Library).
 * Rendered in a portal on <body> with fixed positioning, so the scrolling sidebar never clips it;
 * it opens upward when there is no room below and stays inside the viewport. Closes on a click
 * outside, Escape, sidebar scroll or window resize.
 */
function TileMenu({ sym, anchor, owner, onClose }: { sym: SymbolDef; anchor: MenuAnchor; owner: HTMLElement | null; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const readOnly = isReadOnlySymbol(sym);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let top = anchor.bottom + 2;
    // Open upward when there is no room below, or when the menu would cover the sidebar footer
    // (the buttons under the scrolling list) and fits above.
    const list = owner?.closest('.overflow-y-auto');
    const bottom = Math.min(vh - EDGE, list ? list.getBoundingClientRect().bottom : vh);
    if (top + h > vh - EDGE || (top + h > bottom && anchor.top - h - 2 >= EDGE)) top = anchor.top - h - 2;
    top = Math.max(EDGE, Math.min(top, vh - h - EDGE));
    const left = Math.max(EDGE, Math.min(anchor.right - w, vw - w - EDGE));
    setPos({ left, top });
  }, [anchor, owner]);
  useEffect(() => {
    const close = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !owner?.contains(t)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const scroll = (e: Event) => !ref.current?.contains(e.target as Node) && onClose();
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', key, true);
    window.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', onClose);
    ref.current?.querySelector('button')?.focus();
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose, owner]);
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
  return createPortal(
    <div
      ref={ref}
      role="menu"
      className="fixed z-50 w-44 rounded-md border border-slate-200 bg-white p-1 shadow-lg"
      style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 }}
      data-testid="tile-menu"
    >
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
    </div>,
    document.body,
  );
}

function SymbolTile({ sym, showCategory = false }: { sym: SymbolDef; showCategory?: boolean }) {
  const activeId = useEditor((s) => (s.tool.kind === 'place' ? s.tool.symbolId : null));
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const ts = LIBRARY_SIZES[useContext(SizeContext)];
  return (
    <div
      className="group relative"
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ left: e.clientX, top: e.clientY, right: e.clientX, bottom: e.clientY });
      }}
    >
      <button
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(DRAG_MIME, sym.id);
          e.dataTransfer.effectAllowed = 'copy';
        }}
        onClick={() => A.startPlace(sym.id)}
        title={tooltip(sym)}
        data-testid={`sym-${sym.id}`}
        className={`flex h-full w-full flex-col items-center gap-0.5 rounded-md border px-0.5 pb-1 pt-1 transition-colors ${
          activeId === sym.id ? 'border-blue-400 bg-blue-50' : 'border-transparent hover:border-slate-200 hover:bg-slate-50'
        }`}
      >
        <SymbolPreview sym={sym} size={ts.icon} className="shrink-0" />
        <span
          className="line-clamp-2 w-full break-words text-center leading-tight text-slate-600"
          style={{ fontSize: ts.name }}
          data-testid="tile-name"
        >
          {sym.name}
        </span>
        {showCategory && (
          <span className="w-full truncate text-center leading-tight text-slate-400" style={{ fontSize: Math.max(10, ts.name - 2) }}>
            {sym.library === 'eim' ? `EIM · ${sym.category}` : sym.category}
          </span>
        )}
      </button>
      <button
        className={`absolute right-0.5 top-0.5 rounded bg-white/90 px-0.5 text-slate-400 shadow-sm hover:text-slate-800 ${menu ? 'block' : 'hidden group-hover:block'}`}
        title="Symbol actions"
        aria-label={`Actions for ${sym.name}`}
        ref={moreRef}
        data-testid={`sym-menu-${sym.id}`}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu((m) => (m ? null : { left: r.left, top: r.top, right: r.right, bottom: r.bottom }));
        }}
      >
        <Icon.More />
      </button>
      {menu && <TileMenu sym={sym} anchor={menu} owner={moreRef.current} onClose={closeMenu} />}
    </div>
  );
}

function Section({ title, children, defaultOpen = true, grid = true, testId }: { title: string; children: ReactNode; defaultOpen?: boolean; grid?: boolean; testId?: string }) {
  const [open, setOpen] = useState(defaultOpen);
  const tg = useTileGrid();
  return (
    <div className="px-2 py-0.5" data-testid={testId}>
      <button
        className="flex w-full items-center justify-between px-1 py-1 text-[14px] font-semibold uppercase tracking-wide text-slate-500 hover:text-slate-800"
        onClick={() => setOpen((o) => !o)}
      >
        {title}
        <span className={`transition-transform ${open ? 'rotate-90' : ''}`}>
          <Icon.ChevronRight />
        </span>
      </button>
      {open && (grid ? <div className={`${tg.className} pb-1 pt-0.5`} style={tg.style}>{children}</div> : children)}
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
          className="flex flex-1 items-center gap-1 rounded px-1 py-0.5 text-left text-[15px] font-semibold text-slate-700 hover:bg-slate-100"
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

/**
 * Insert Image: a PNG or SVG picture as an object on the drawing (not a library symbol). The
 * file is read, checked and stored in the project; errors are shown as a message.
 */
function InsertImageButton() {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        className="btn col-span-2 gap-1 whitespace-nowrap px-1.5 text-[14px]"
        onClick={() => input.current?.click()}
        title="Insert a PNG or SVG picture into the drawing (it is stored in the project file)"
        data-testid="insert-image"
      >
        <Icon.Upload /> Insert Image
      </button>
      <input
        ref={input}
        type="file"
        accept={IMAGE_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void insertImageFile(f);
        }}
        data-testid="insert-image-input"
      />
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
  const [width, setWidth] = useState(readWidth);
  const [size, setSize] = useState(readSize);
  const onSize = useCallback((s: LibrarySize) => {
    setSize(s);
    saveSize(s);
  }, []);
  const tg = LIBRARY_SIZES[size];
  const onWidth = useCallback((w: number, save: boolean) => {
    setWidth(w);
    if (save) saveWidth(w);
  }, []);
  // Keep the width valid when the window shrinks.
  useEffect(() => {
    const fit = () => setWidth((w) => clampWidth(w));
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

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
    <SizeContext.Provider value={size}>
      <aside className="relative flex shrink-0 flex-col border-r border-slate-200 bg-white" style={{ width }} data-testid="sidebar" data-library-size={size}>
        <SidebarResizer width={width} onWidth={onWidth} />
        <div className="flex items-center gap-1 border-b border-slate-200 p-2">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-slate-400">
              <Icon.Search />
            </span>
            <input
              className="input pl-7 text-[14px]"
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
          <LibrarySizeControl size={size} onSize={onSize} />
          <button className="rounded p-1.5 text-slate-500 hover:bg-slate-100" onClick={toggle} title="Hide library">
            <Icon.ChevronLeft />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {results ? (
            <div className="p-2" data-testid="search-results">
              {results.length ? (
                <div className="grid gap-0.5" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${tg.col}px, 1fr))` }}>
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
                <Section title="Recent" testId="recent">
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
          <button className="btn gap-1 whitespace-nowrap px-1.5 text-[14px]" onClick={() => setDialog({ type: 'import-svg' })}>
            <Icon.Upload /> Import SVG
          </button>
          <button className="btn gap-1 whitespace-nowrap px-1.5 text-[14px]" onClick={() => setDialog({ type: 'ic' })}>
            <Icon.Chip /> IC Builder
          </button>
          <InsertImageButton />
        </div>
      </aside>
    </SizeContext.Provider>
  );
}
